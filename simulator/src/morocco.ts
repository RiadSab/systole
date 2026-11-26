// The simulated actors and the numbers that drive them.
//
// Regions and institution types are real; behaviour is invented. The misbehaving
// clinic has a fictional name on purpose.

export const Role = { BloodCentre: 1, Hospital: 2 } as const;
export const Component = { RedCells: 0, Platelets: 1, Plasma: 2 } as const;
export const DiscardReason = { Expired: 0, Damaged: 1, FailedTest: 2, Other: 3 } as const;

export type ComponentId = (typeof Component)[keyof typeof Component];

const DAY = 86_400;

/** Shelf life per component, in seconds (usual storage rules). */
export const shelfLife: Record<ComponentId, number> = {
  [Component.RedCells]: 42 * DAY,
  [Component.Platelets]: 5 * DAY,
  [Component.Plasma]: 365 * DAY,
};

/**
 * Anvil's default accounts, by index. Index 0 deploys the contract and plays the AMSD.
 * Index 9 is never registered and plays an outsider trying to inject fake bags.
 */
export const actors = {
  amsd: { index: 0, name: "AMSD (registry)" },
  centre: { index: 1, name: "CRTS Casablanca-Settat", role: Role.BloodCentre },
  chu: { index: 2, name: "CHU Casablanca", role: Role.Hospital },
  clinic: { index: 3, name: "Clinique Atlas (fictive)", role: Role.Hospital },
  outsider: { index: 9, name: "Unregistered account" },
} as const;

/**
 * Approximate ABO/Rh distribution, in contract enum order
 * (O+, O-, A+, A-, B+, B-, AB+, AB-). Illustrative, not an official statistic.
 */
export const bloodGroupWeights = [0.41, 0.05, 0.3, 0.04, 0.12, 0.02, 0.05, 0.01];

export const scenario = {
  seed: 2026,
  days: 60,
  donationsPerDay: 12,
  /** Every donation gives red cells; some also give plasma or platelets. */
  plasmaShare: 0.5,
  plateletShare: 0.3,
  /** Share of each day's shippable stock sent to the CHU; the rest goes to the clinic. */
  chuShare: 0.65,
  /** Plasma keeps for a year, so most of it stays at the centre. */
  plasmaShippedShare: 0.3,

  /** Honest hospital: chance per day that a held unit is used. */
  chuDailyUse: { [Component.RedCells]: 0.3, [Component.Platelets]: 0.6, [Component.Plasma]: 0.15 },
  chuDamagedRate: 0.01,

  /** Share of deliveries the CHU refuses on arrival (broken cold chain); they go back to the centre. */
  chuRejectRate: 0.02,
  /** Share of deliveries the clinic takes in but never signs for, so they never enter its stock. */
  clinicUnsignedShare: 0.1,

  /** Clinic: a few units are really used, many are written off, the rest vanish off the record. */
  clinicTransfusedShare: 0.2,
  clinicDamagedShare: 0.35,
  /** Day on which the clinic tries to cheat the contract directly. */
  cheatDay: 10,
};

export const DAY_SECONDS = DAY;
