// Staging only: set the exact RTDB URL and a separate Firebase web config for the first cloud test.
// Never enable on the published site before authorization, rules and quota tests pass.
globalThis.CombatMapsHybridConfig = Object.freeze({ enabled: false, databaseURL: "", firebaseConfig: null });
