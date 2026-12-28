export function capabilitiesFor(user) {
  const adult = user.capabilityBand === 'adult' && Number.isInteger(user.age) && user.age >= 18
  const active = user.status === 'active'
  const tracking = active && adult && user.suitability === 'eligible'
  return { workout: active, nutrition: tracking, bodyweight: tracking, adultProgression: active && adult }
}
export function onboardingFor(user) {
  const profileComplete = Boolean(user.profileCompletedAt)
  const firstPlanCompleted = Boolean(user.firstPlanCompletedAt)
  return { profileComplete, firstPlanCompleted, complete: profileComplete && firstPlanCompleted }
}
