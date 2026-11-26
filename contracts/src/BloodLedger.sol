// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title BloodLedger
/// @notice Public history of every blood unit, signed by the institution that holds it.
/// @dev No personal data is stored. A unit is known only by a random ID printed on the
///      donor's receipt and on the bag label. Every state change emits an event so that
///      anyone can rebuild the full history from the chain's logs.
contract BloodLedger {
    enum Role {
        None,
        BloodCentre,
        Hospital
    }

    enum Component {
        RedCells,
        Platelets,
        Plasma
    }

    enum BloodGroup {
        OPos,
        ONeg,
        APos,
        ANeg,
        BPos,
        BNeg,
        ABPos,
        ABNeg
    }

    enum Status {
        None,
        Available,
        Transfused,
        Discarded
    }

    enum DiscardReason {
        Expired,
        Damaged,
        FailedTest,
        Other
    }

    struct Institution {
        Role role;
        string name;
    }

    struct Unit {
        Status status;
        Component component;
        BloodGroup bloodGroup;
        address holder;
        uint64 collectedAt;
        uint64 expiresAt;
    }

    /// @notice The registry owner. In the simulation this account stands for the AMSD.
    address public immutable authority;

    mapping(address => Institution) private _institutions;
    mapping(bytes32 => Unit) private _units;

    event InstitutionRegistered(address indexed institution, Role role, string name);
    event Collected(
        bytes32 indexed unitId,
        address indexed centre,
        Component component,
        BloodGroup bloodGroup,
        uint64 expiresAt,
        uint64 at
    );
    event Transferred(bytes32 indexed unitId, address indexed from, address indexed to, uint64 at);
    event Transfused(bytes32 indexed unitId, address indexed hospital, uint64 at);
    event Discarded(bytes32 indexed unitId, address indexed holder, DiscardReason reason, uint64 at);

    error NotAuthority();
    error WrongRole(address caller, Role required);
    error AlreadyRegistered(address institution);
    error InvalidRole();
    error InvalidUnitId();
    error UnitExists(bytes32 unitId);
    error UnknownUnit(bytes32 unitId);
    error NotHolder(bytes32 unitId, address caller);
    error NotAvailable(bytes32 unitId, Status status);
    error UnitExpired(bytes32 unitId);
    error NotYetExpired(bytes32 unitId);
    error InvalidExpiry();
    error UnknownRecipient(address to);
    error SelfTransfer();

    modifier onlyAuthority() {
        if (msg.sender != authority) revert NotAuthority();
        _;
    }

    modifier onlyRole(Role role) {
        if (_institutions[msg.sender].role != role) revert WrongRole(msg.sender, role);
        _;
    }

    constructor() {
        authority = msg.sender;
    }

    // ---------------------------------------------------------------- registry

    function registerInstitution(address institution, Role role, string calldata name) external onlyAuthority {
        if (role == Role.None) revert InvalidRole();
        if (_institutions[institution].role != Role.None) revert AlreadyRegistered(institution);
        _institutions[institution] = Institution({role: role, name: name});
        emit InstitutionRegistered(institution, role, name);
    }

    function getInstitution(address account) external view returns (Institution memory) {
        return _institutions[account];
    }

    // ---------------------------------------------------------------- unit life cycle

    /// @notice A blood centre records a donated, tested unit as available.
    function collect(bytes32 unitId, Component component, BloodGroup bloodGroup, uint64 expiresAt)
        external
        onlyRole(Role.BloodCentre)
    {
        if (unitId == bytes32(0)) revert InvalidUnitId();
        if (_units[unitId].status != Status.None) revert UnitExists(unitId);
        if (expiresAt <= block.timestamp) revert InvalidExpiry();

        _units[unitId] = Unit({
            status: Status.Available,
            component: component,
            bloodGroup: bloodGroup,
            holder: msg.sender,
            collectedAt: uint64(block.timestamp),
            expiresAt: expiresAt
        });
        emit Collected(unitId, msg.sender, component, bloodGroup, expiresAt, uint64(block.timestamp));
    }

    /// @notice The current holder hands a unit to another registered institution.
    function transfer(bytes32 unitId, address to) external {
        Unit storage unit = _heldAvailable(unitId);
        if (block.timestamp >= unit.expiresAt) revert UnitExpired(unitId);
        if (_institutions[to].role == Role.None) revert UnknownRecipient(to);
        if (to == msg.sender) revert SelfTransfer();

        unit.holder = to;
        emit Transferred(unitId, msg.sender, to, uint64(block.timestamp));
    }

    /// @notice The hospital holding a unit records that it was given to a patient.
    function transfuse(bytes32 unitId) external onlyRole(Role.Hospital) {
        Unit storage unit = _heldAvailable(unitId);
        if (block.timestamp >= unit.expiresAt) revert UnitExpired(unitId);

        unit.status = Status.Transfused;
        emit Transfused(unitId, msg.sender, uint64(block.timestamp));
    }

    /// @notice The holder removes a unit from stock. "Expired" is accepted only after expiry.
    function discard(bytes32 unitId, DiscardReason reason) external {
        Unit storage unit = _heldAvailable(unitId);
        if (reason == DiscardReason.Expired && block.timestamp < unit.expiresAt) revert NotYetExpired(unitId);

        unit.status = Status.Discarded;
        emit Discarded(unitId, msg.sender, reason, uint64(block.timestamp));
    }

    function getUnit(bytes32 unitId) external view returns (Unit memory) {
        return _units[unitId];
    }

    function _heldAvailable(bytes32 unitId) private view returns (Unit storage u) {
        u = _units[unitId];
        if (u.status == Status.None) revert UnknownUnit(unitId);
        if (u.holder != msg.sender) revert NotHolder(unitId, msg.sender);
        if (u.status != Status.Available) revert NotAvailable(unitId, u.status);
    }
}
