// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {BloodLedger} from "../src/BloodLedger.sol";

contract BloodLedgerTest is Test {
    BloodLedger ledger;

    address amsd = makeAddr("amsd");
    address centre = makeAddr("centre");
    address hospital = makeAddr("hospital");
    address clinic = makeAddr("clinic");
    address stranger = makeAddr("stranger");

    bytes32 constant UNIT = keccak256("unit-1");
    uint64 constant SHELF_LIFE = 42 days;

    function setUp() public {
        vm.warp(1_700_000_000);
        vm.prank(amsd);
        ledger = new BloodLedger();

        vm.startPrank(amsd);
        ledger.registerInstitution(centre, BloodLedger.Role.BloodCentre, "Centre");
        ledger.registerInstitution(hospital, BloodLedger.Role.Hospital, "Hospital");
        ledger.registerInstitution(clinic, BloodLedger.Role.Hospital, "Clinic");
        vm.stopPrank();
    }

    function _collect(bytes32 id) internal {
        vm.prank(centre);
        ledger.collect(id, BloodLedger.Component.RedCells, BloodLedger.BloodGroup.OPos, _expiry());
    }

    function _expiry() internal view returns (uint64) {
        return uint64(block.timestamp) + SHELF_LIFE;
    }

    function _collectAndSend(bytes32 id, address to) internal {
        _collect(id);
        vm.prank(centre);
        ledger.dispatch(id, to);
        vm.prank(to);
        ledger.confirmReceipt(id);
    }

    // ------------------------------------------------------------ registry

    function test_AuthorityIsDeployer() public view {
        assertEq(ledger.authority(), amsd);
    }

    function test_RegisterInstitution() public view {
        BloodLedger.Institution memory inst = ledger.getInstitution(centre);
        assertEq(uint8(inst.role), uint8(BloodLedger.Role.BloodCentre));
        assertEq(inst.name, "Centre");
    }

    function test_RevertWhen_NonAuthorityRegisters() public {
        vm.prank(stranger);
        vm.expectRevert(BloodLedger.NotAuthority.selector);
        ledger.registerInstitution(stranger, BloodLedger.Role.Hospital, "Fake");
    }

    function test_RevertWhen_RegisteringTwice() public {
        vm.prank(amsd);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.AlreadyRegistered.selector, clinic));
        ledger.registerInstitution(clinic, BloodLedger.Role.BloodCentre, "Clinic again");
    }

    function test_RevertWhen_RegisteringWithoutRole() public {
        vm.prank(amsd);
        vm.expectRevert(BloodLedger.InvalidRole.selector);
        ledger.registerInstitution(stranger, BloodLedger.Role.None, "Nobody");
    }

    // ------------------------------------------------------------ collect

    function test_CollectRecordsUnit() public {
        vm.expectEmit(address(ledger));
        emit BloodLedger.Collected(
            UNIT,
            centre,
            BloodLedger.Component.RedCells,
            BloodLedger.BloodGroup.OPos,
            _expiry(),
            uint64(block.timestamp)
        );
        _collect(UNIT);

        BloodLedger.Unit memory u = ledger.getUnit(UNIT);
        assertEq(uint8(u.status), uint8(BloodLedger.Status.Available));
        assertEq(u.holder, centre);
        assertEq(u.collectedAt, block.timestamp);
        assertEq(u.expiresAt, block.timestamp + SHELF_LIFE);
    }

    function test_RevertWhen_HospitalCollects() public {
        vm.prank(hospital);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.WrongRole.selector, hospital, BloodLedger.Role.BloodCentre)
        );
        ledger.collect(UNIT, BloodLedger.Component.RedCells, BloodLedger.BloodGroup.OPos, _expiry());
    }

    function test_RevertWhen_StrangerCollects() public {
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.WrongRole.selector, stranger, BloodLedger.Role.BloodCentre)
        );
        ledger.collect(UNIT, BloodLedger.Component.RedCells, BloodLedger.BloodGroup.OPos, _expiry());
    }

    function test_RevertWhen_UnitIdReused() public {
        _collect(UNIT);
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.UnitExists.selector, UNIT));
        ledger.collect(UNIT, BloodLedger.Component.Plasma, BloodLedger.BloodGroup.ANeg, _expiry());
    }

    function test_RevertWhen_UnitIdIsZero() public {
        vm.prank(centre);
        vm.expectRevert(BloodLedger.InvalidUnitId.selector);
        ledger.collect(bytes32(0), BloodLedger.Component.RedCells, BloodLedger.BloodGroup.OPos, _expiry());
    }

    function test_RevertWhen_ExpiryInThePast() public {
        vm.prank(centre);
        vm.expectRevert(BloodLedger.InvalidExpiry.selector);
        ledger.collect(
            UNIT, BloodLedger.Component.RedCells, BloodLedger.BloodGroup.OPos, uint64(block.timestamp)
        );
    }

    // ------------------------------------------------------------ dispatch

    function test_DispatchKeepsSenderAsHolder() public {
        _collect(UNIT);
        vm.expectEmit(address(ledger));
        emit BloodLedger.Dispatched(UNIT, centre, hospital, uint64(block.timestamp));
        vm.prank(centre);
        ledger.dispatch(UNIT, hospital);

        BloodLedger.Unit memory u = ledger.getUnit(UNIT);
        assertEq(uint8(u.status), uint8(BloodLedger.Status.InTransit));
        assertEq(u.holder, centre);
        assertEq(u.recipient, hospital);
    }

    function test_HospitalCanForwardToAnotherHospital() public {
        _collectAndSend(UNIT, hospital);
        vm.prank(hospital);
        ledger.dispatch(UNIT, clinic);
        vm.prank(clinic);
        ledger.confirmReceipt(UNIT);
        assertEq(ledger.getUnit(UNIT).holder, clinic);
    }

    function test_RevertWhen_NonHolderDispatches() public {
        _collectAndSend(UNIT, hospital);
        vm.prank(clinic);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotHolder.selector, UNIT, clinic));
        ledger.dispatch(UNIT, clinic);
    }

    function test_RevertWhen_DispatchToUnregistered() public {
        _collect(UNIT);
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.UnknownRecipient.selector, stranger));
        ledger.dispatch(UNIT, stranger);
    }

    function test_RevertWhen_DispatchToSelf() public {
        _collect(UNIT);
        vm.prank(centre);
        vm.expectRevert(BloodLedger.SelfTransfer.selector);
        ledger.dispatch(UNIT, centre);
    }

    function test_RevertWhen_DispatchExpiredUnit() public {
        _collect(UNIT);
        vm.warp(block.timestamp + SHELF_LIFE);
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.UnitExpired.selector, UNIT));
        ledger.dispatch(UNIT, hospital);
    }

    function test_RevertWhen_DispatchUnknownUnit() public {
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.UnknownUnit.selector, UNIT));
        ledger.dispatch(UNIT, hospital);
    }

    // ------------------------------------------------------------ receipt and rejection

    function _dispatch(bytes32 id, address to) internal {
        _collect(id);
        vm.prank(centre);
        ledger.dispatch(id, to);
    }

    function test_ConfirmReceiptMakesRecipientHolder() public {
        _dispatch(UNIT, hospital);
        vm.expectEmit(address(ledger));
        emit BloodLedger.Received(UNIT, centre, hospital, uint64(block.timestamp));
        vm.prank(hospital);
        ledger.confirmReceipt(UNIT);

        BloodLedger.Unit memory u = ledger.getUnit(UNIT);
        assertEq(uint8(u.status), uint8(BloodLedger.Status.Available));
        assertEq(u.holder, hospital);
        assertEq(u.recipient, address(0));
    }

    function test_RejectReturnsUnitToSender() public {
        _dispatch(UNIT, hospital);
        vm.expectEmit(address(ledger));
        emit BloodLedger.Rejected(UNIT, centre, hospital, uint64(block.timestamp));
        vm.prank(hospital);
        ledger.rejectDelivery(UNIT);

        BloodLedger.Unit memory u = ledger.getUnit(UNIT);
        assertEq(uint8(u.status), uint8(BloodLedger.Status.Available));
        assertEq(u.holder, centre);
        assertEq(u.recipient, address(0));

        // The sender must now account for the returned unit.
        vm.prank(centre);
        ledger.discard(UNIT, BloodLedger.DiscardReason.Damaged);
    }

    function test_ConfirmReceiptAllowedAfterExpiry() public {
        _dispatch(UNIT, hospital);
        vm.warp(block.timestamp + SHELF_LIFE);
        vm.startPrank(hospital);
        ledger.confirmReceipt(UNIT);
        ledger.discard(UNIT, BloodLedger.DiscardReason.Expired);
        vm.stopPrank();
        assertEq(uint8(ledger.getUnit(UNIT).status), uint8(BloodLedger.Status.Discarded));
    }

    function test_RevertWhen_OtherInstitutionConfirms() public {
        _dispatch(UNIT, hospital);
        vm.prank(clinic);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotRecipient.selector, UNIT, clinic));
        ledger.confirmReceipt(UNIT);
    }

    function test_RevertWhen_SenderConfirmsOwnDispatch() public {
        _dispatch(UNIT, hospital);
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotRecipient.selector, UNIT, centre));
        ledger.confirmReceipt(UNIT);
    }

    function test_RevertWhen_OtherInstitutionRejects() public {
        _dispatch(UNIT, hospital);
        vm.prank(clinic);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotRecipient.selector, UNIT, clinic));
        ledger.rejectDelivery(UNIT);
    }

    function test_RevertWhen_ConfirmingUnitNotInTransit() public {
        _collect(UNIT);
        vm.prank(hospital);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.NotInTransit.selector, UNIT, BloodLedger.Status.Available)
        );
        ledger.confirmReceipt(UNIT);
    }

    function test_RevertWhen_RejectingTwice() public {
        _dispatch(UNIT, hospital);
        vm.startPrank(hospital);
        ledger.rejectDelivery(UNIT);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.NotInTransit.selector, UNIT, BloodLedger.Status.Available)
        );
        ledger.rejectDelivery(UNIT);
        vm.stopPrank();
    }

    function test_RevertWhen_ConfirmingUnknownUnit() public {
        vm.prank(hospital);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.UnknownUnit.selector, UNIT));
        ledger.confirmReceipt(UNIT);
    }

    function test_RevertWhen_RecipientUsesUnitBeforeSigning() public {
        _dispatch(UNIT, hospital);
        vm.prank(hospital);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotHolder.selector, UNIT, hospital));
        ledger.transfuse(UNIT);
    }

    function test_RevertWhen_SenderActsOnUnitInTransit() public {
        _dispatch(UNIT, hospital);
        bytes memory inTransit =
            abi.encodeWithSelector(BloodLedger.NotAvailable.selector, UNIT, BloodLedger.Status.InTransit);

        vm.startPrank(centre);
        vm.expectRevert(inTransit);
        ledger.discard(UNIT, BloodLedger.DiscardReason.Damaged);
        vm.expectRevert(inTransit);
        ledger.dispatch(UNIT, clinic);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ transfuse

    function test_TransfuseClosesUnit() public {
        _collectAndSend(UNIT, hospital);
        vm.expectEmit(address(ledger));
        emit BloodLedger.Transfused(UNIT, hospital, uint64(block.timestamp));
        vm.prank(hospital);
        ledger.transfuse(UNIT);
        assertEq(uint8(ledger.getUnit(UNIT).status), uint8(BloodLedger.Status.Transfused));
    }

    function test_RevertWhen_CentreTransfuses() public {
        _collect(UNIT);
        vm.prank(centre);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.WrongRole.selector, centre, BloodLedger.Role.Hospital)
        );
        ledger.transfuse(UNIT);
    }

    function test_RevertWhen_HospitalTransfusesUnitItDoesNotHold() public {
        _collectAndSend(UNIT, hospital);
        vm.prank(clinic);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotHolder.selector, UNIT, clinic));
        ledger.transfuse(UNIT);
    }

    function test_RevertWhen_TransfuseExpiredUnit() public {
        _collectAndSend(UNIT, hospital);
        vm.warp(block.timestamp + SHELF_LIFE);
        vm.prank(hospital);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.UnitExpired.selector, UNIT));
        ledger.transfuse(UNIT);
    }

    function test_RevertWhen_TransfusedTwice() public {
        _collectAndSend(UNIT, hospital);
        vm.startPrank(hospital);
        ledger.transfuse(UNIT);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.NotAvailable.selector, UNIT, BloodLedger.Status.Transfused)
        );
        ledger.transfuse(UNIT);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ discard

    function test_DiscardDamagedBeforeExpiry() public {
        _collectAndSend(UNIT, clinic);
        vm.expectEmit(address(ledger));
        emit BloodLedger.Discarded(UNIT, clinic, BloodLedger.DiscardReason.Damaged, uint64(block.timestamp));
        vm.prank(clinic);
        ledger.discard(UNIT, BloodLedger.DiscardReason.Damaged);
        assertEq(uint8(ledger.getUnit(UNIT).status), uint8(BloodLedger.Status.Discarded));
    }

    function test_DiscardExpiredAfterExpiry() public {
        _collectAndSend(UNIT, hospital);
        vm.warp(block.timestamp + SHELF_LIFE);
        vm.prank(hospital);
        ledger.discard(UNIT, BloodLedger.DiscardReason.Expired);
        assertEq(uint8(ledger.getUnit(UNIT).status), uint8(BloodLedger.Status.Discarded));
    }

    function test_RevertWhen_ExpiredClaimedEarly() public {
        _collectAndSend(UNIT, clinic);
        vm.warp(block.timestamp + SHELF_LIFE - 1);
        vm.prank(clinic);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotYetExpired.selector, UNIT));
        ledger.discard(UNIT, BloodLedger.DiscardReason.Expired);
    }

    function test_RevertWhen_DiscardTransfusedUnit() public {
        _collectAndSend(UNIT, hospital);
        vm.startPrank(hospital);
        ledger.transfuse(UNIT);
        vm.expectRevert(
            abi.encodeWithSelector(BloodLedger.NotAvailable.selector, UNIT, BloodLedger.Status.Transfused)
        );
        ledger.discard(UNIT, BloodLedger.DiscardReason.Other);
        vm.stopPrank();
    }

    function test_RevertWhen_NonHolderDiscards() public {
        _collectAndSend(UNIT, hospital);
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotHolder.selector, UNIT, centre));
        ledger.discard(UNIT, BloodLedger.DiscardReason.FailedTest);
    }

    // ------------------------------------------------------------ properties

    /// Whatever expiry a centre sets, "Expired" is never accepted one second early.
    function testFuzz_ExpiredNeverAcceptedEarly(uint32 shelfLife, uint32 elapsed) public {
        vm.assume(shelfLife > 0 && elapsed < shelfLife);
        uint64 expiresAt = uint64(block.timestamp) + shelfLife;
        vm.prank(centre);
        ledger.collect(UNIT, BloodLedger.Component.Platelets, BloodLedger.BloodGroup.BNeg, expiresAt);

        vm.warp(block.timestamp + elapsed);
        vm.prank(centre);
        vm.expectRevert(abi.encodeWithSelector(BloodLedger.NotYetExpired.selector, UNIT));
        ledger.discard(UNIT, BloodLedger.DiscardReason.Expired);
    }
}
