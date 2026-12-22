// In-memory platform killswitch state, shared by commerce (checkout guard) and admin (toggle).
// shortcut: process-local and lost on restart; the platform agent moves this to the platform_flags table.
export const platformKillswitch = {
  killswitchActive: false,
  reason: "",
  updatedAt: new Date().toISOString(),
  updatedBy: "system",
};
