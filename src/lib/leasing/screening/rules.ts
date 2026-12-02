/**
 * Stephen's tenant screening rules (final Dec 2 2026). Mirror of
 * /mnt/project-files/screening-reviewer/rules.yaml. Change only on Stephen's own word.
 *
 * Sources (Stephen, Dec 2 2026 ET):
 * - 1:29 PM: "I don't do violent crimes, as if somebody got hurt. I definitely don't do
 *   pedophiles or people that assaulted old people or kids or anything like that, rapists".
 * - 1:32 PM: "I would say the last 7 years, but still, I want my staff to be safe."
 * - 1:33 PM: "I don't care about medical collections, but definitely when they owe a landlord ...
 *   credit score preferably over 550." Landlord debt: "Keep Conditional".
 *
 * The reviewer only recommends. Stephen alone approves. It never contacts an applicant,
 * never declines anyone on its own, never orders or reruns a screening.
 */
export const SCREENING_RULES = {
  version: 1,
  violentLookbackYears: 7, // within: Decline; older: Conditional with offense and date named
  evictionJudgmentYears: 3, // judgment within: Decline
  declineIfIdentityNotVerified: true,
  conditionalIfOwesPastLandlord: true, // any amount; never an automatic Decline
  conditionalIfNonMedicalCollectionsOver: 3000, // medical ignored entirely
  conditionalIfCreditScoreBelow: 550,
  conditionalIfIncomeBelowRentMultiple: 2.5, // gross monthly income vs the applicant's share (Section 8: tenant portion)
} as const;
export type ScreeningRules = typeof SCREENING_RULES;
