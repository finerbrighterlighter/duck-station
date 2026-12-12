// Test accounts of the throwaway PocketBase (test/setup-pb.ts). Import from here in
// jsdom tests: setup-pb.ts itself uses Node-only modules.
export const SUPERUSER = { email: "superuser@test.local", password: "superuser-pass-123" };
export const EDITOR = { email: "editor@test.local", password: "editor-pass-123" };
