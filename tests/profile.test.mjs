import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

function load(relativePath, modules = {}) {
  const exports = {};
  const code = ts.transpileModule(
    readFileSync(new URL(relativePath, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ESNext,
      },
    },
  ).outputText;
  runInNewContext(code, {
    exports,
    require: name =>
      Object.hasOwn(modules, name) ? modules[name] : require(name),
    console,
    process,
  });
  return exports;
}

const searchParams = load("../lib/validation/search-params.ts");
const { parseProfileTab } = load(
  "../app/(authenticated)/(approved)/profile/tabs.ts",
  { "@/lib/validation/search-params": searchParams },
);

test("profile tab comes from ?tab= and falls back to details", () => {
  assert.equal(parseProfileTab({}), "details");
  assert.equal(parseProfileTab({ tab: "access" }), "access");
  assert.equal(parseProfileTab({ tab: " ai-processing " }), "ai-processing");
  assert.equal(parseProfileTab({ tab: "bogus" }), "details");
  assert.equal(parseProfileTab({ tab: ["bogus", "access"] }), "access");
  assert.equal(
    parseProfileTab(
      searchParams.toSearchParams(new URLSearchParams("tab=access")),
    ),
    "access",
  );
});

test("admins and members see different capabilities", () => {
  const { getCapabilities } = load("../lib/auth/capabilities.ts");
  const admin = getCapabilities(true);
  const member = getCapabilities(false);

  assert.ok(admin.includes("Approve and reject access requests"));
  assert.ok(admin.includes("Manage people and access"));
  assert.ok(
    !member.some(capability => /access requests|people/.test(capability)),
  );
  assert.ok(member.length > 0);
});

test("initials trim spaces and keep characters outside the BMP whole", () => {
  const { getInitials } = load("../lib/utils.ts");

  assert.equal(getInitials("jiwoo", "park"), "JP");
  assert.equal(getInitials("  Jiwoo ", " Park  "), "JP");
  assert.equal(getInitials("Jiwoo", ""), "J");
  assert.equal(getInitials("😀Alex", "Ng"), "😀N");
});

function loadProfileActions({
  currentEmail = "jiwoo@example.org",
  sessionEmail = currentEmail,
  pendingEmail = null,
  updateUserError = null,
  resendError = null,
  emailStateError = null,
  profileUpdateError = null,
  accessError = null,
} = {}) {
  const calls = { updateUser: [], resend: [], cookies: [], profile: [] };
  const supabase = {
    auth: {
      updateUser: async (...args) => {
        calls.updateUser.push(args);
        return { error: updateUserError };
      },
      resend: async params => {
        calls.resend.push(params);
        return { error: resendError };
      },
    },
  };
  const actions = load("../actions/profile/actions.ts", {
    "@/actions/onboarding/validation": load(
      "../actions/onboarding/validation.ts",
    ),
    "@/actions/supabase/profile": {
      updateUserProfile: async (...args) => {
        if (profileUpdateError) throw profileUpdateError;
        calls.profile.push(args);
      },
    },
    "@/actions/supabase/server": {
      createSupabaseServerClient: async () => supabase,
    },
    "@/lib/auth/access": {
      requireApprovedUser: async () => {
        if (accessError) throw accessError;
        return { userId: "user-1", email: sessionEmail };
      },
    },
    "@/lib/auth/user": {
      getAuthEmailState: async () => {
        if (emailStateError) throw emailStateError;
        return { email: currentEmail, pendingEmail };
      },
    },
    "@/lib/validation/email": load("../lib/validation/email.ts"),
    "next/cache": { revalidatePath: () => {} },
    "next/headers": {
      cookies: async () => ({
        set: (name, value) => calls.cookies.push([name, value]),
      }),
      headers: async () => new Map([["origin", "http://localhost:3000"]]),
    },
  });
  return { actions, calls };
}

function profileForm(email) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    firstName: "Jiwoo",
    lastName: "Park",
    phone: "5105550187",
    organization: "Zero Abuse Project",
    role: "Platform lead",
    email,
  }))
    form.set(key, value);
  return form;
}

test("saving without an email change skips the extra Auth request", async () => {
  const { actions, calls } = loadProfileActions({
    emailStateError: new Error("Unexpected Auth request"),
  });
  const form = profileForm("jiwoo@example.org");
  form.delete("email");
  const result = await actions.submitProfileUpdate({}, form);

  assert.equal(result.status, "saved");
  assert.equal(calls.profile.length, 1);
  assert.equal(calls.updateUser.length, 0);
  assert.equal(calls.cookies.length, 0);
});

test("a new email starts the change and reports where the link went", async () => {
  const { actions, calls } = loadProfileActions();
  const result = await actions.submitProfileUpdate(
    {},
    profileForm("new@example.org"),
  );

  assert.equal(result.status, "email-change-sent");
  assert.equal(result.pendingEmail, "new@example.org");
  assert.equal(result.fields.email, "jiwoo@example.org");
  assert.deepEqual(calls.cookies, [
    ["email-change-requested", "new@example.org"],
  ]);
});

test("an explicit change back to the session email still checks current Auth state", async () => {
  const { actions, calls } = loadProfileActions({
    currentEmail: "new@example.org",
    sessionEmail: "jiwoo@example.org",
  });

  const result = await actions.submitProfileUpdate(
    {},
    profileForm("jiwoo@example.org"),
  );

  assert.equal(result.status, "email-change-sent");
  assert.equal(result.pendingEmail, "jiwoo@example.org");
  assert.equal(calls.updateUser[0][0].email, "jiwoo@example.org");
});

test("a failed email change keeps the other edits and has no status", async () => {
  const { actions } = loadProfileActions({
    updateUserError: { message: "boom" },
  });
  const result = await actions.submitProfileUpdate(
    {},
    profileForm("new@example.org"),
  );

  assert.equal(result.status, undefined);
  assert.ok(result.errors.email);
  assert.equal(result.message, "Your other changes were saved.");
});

test("a failed auth lookup for an email change stops the save", async () => {
  const { actions, calls } = loadProfileActions({
    emailStateError: new Error("network"),
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await actions.submitProfileUpdate(
      {},
      profileForm("new@example.org"),
    );
    assert.equal(result.status, undefined);
    assert.ok(result.errors.form);
  } finally {
    console.error = originalError;
  }
  assert.equal(calls.profile.length, 0);
});

test("an invalid form is not saved", async () => {
  const { actions, calls } = loadProfileActions();
  const form = profileForm("not-an-email");
  form.set("firstName", " ");
  const result = await actions.submitProfileUpdate({}, form);

  assert.equal(result.status, undefined);
  assert.ok(result.errors.firstName);
  assert.ok(result.errors.email);
  assert.equal(calls.profile.length, 0);
});

test("resend looks the user up by current email and refreshes the cookie", async () => {
  const { actions, calls } = loadProfileActions({
    pendingEmail: "new@example.org",
  });
  const result = await actions.resendEmailChange();

  assert.equal(result.error, undefined);
  assert.equal(calls.resend.length, 1);
  assert.equal(calls.resend[0].type, "email_change");
  assert.equal(calls.resend[0].email, "jiwoo@example.org");
  assert.deepEqual(calls.cookies, [
    ["email-change-requested", "new@example.org"],
  ]);
});

test("resend without a pending change or when rate limited explains why", async () => {
  const none = loadProfileActions();
  assert.match((await none.actions.resendEmailChange()).error, /no email/);
  assert.equal(none.calls.resend.length, 0);

  const limited = loadProfileActions({
    pendingEmail: "new@example.org",
    resendError: { status: 429, message: "rate limited" },
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.match(
      (await limited.actions.resendEmailChange()).error,
      /wait a minute/,
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(limited.calls.cookies.length, 0);
});

test("blank required profile fields are rejected independently", async () => {
  for (const field of ["firstName", "lastName", "phone"]) {
    const { actions, calls } = loadProfileActions();
    const form = profileForm("jiwoo@example.org");
    form.set(field, "   ");
    const result = await actions.submitProfileUpdate({}, form);
    assert.ok(result.errors[field], field);
    assert.equal(result.fields[field], "   ");
    assert.equal(calls.profile.length, 0);
    assert.equal(calls.updateUser.length, 0);
  }
});

test("profile text limits accept the boundary and reject a direct oversized submission", async () => {
  const { onboardingFieldLimits } = load("../actions/onboarding/validation.ts");
  for (const field of ["firstName", "lastName", "organization", "role"]) {
    const { actions, calls } = loadProfileActions();
    const form = profileForm("jiwoo@example.org");
    form.set(field, "x".repeat(onboardingFieldLimits[field]));
    assert.equal((await actions.submitProfileUpdate({}, form)).status, "saved");
    form.set(field, "x".repeat(onboardingFieldLimits[field] + 1));
    const result = await actions.submitProfileUpdate({}, form);
    assert.ok(result.errors[field], field);
    assert.equal(
      calls.profile.length,
      1,
      "oversized input did not add a write",
    );
  }
});

test("formatted US numbers are normalized and malformed numbers are rejected", async () => {
  for (const phone of [
    "5105550187",
    "(510) 555-0187",
    "+1 (510) 555-0187",
    "15105550187",
  ]) {
    const { actions, calls } = loadProfileActions();
    const form = profileForm("jiwoo@example.org");
    form.set("phone", phone);
    assert.equal(
      (await actions.submitProfileUpdate({}, form)).status,
      "saved",
      phone,
    );
    assert.equal(calls.profile[0][1].phone, "5105550187");
  }
  for (const phone of [
    "123",
    "abcdefghij",
    "5105550187 ext 4",
    "+44 20 7946 0958",
    "1".repeat(21),
  ]) {
    const { actions, calls } = loadProfileActions();
    const form = profileForm("jiwoo@example.org");
    form.set("phone", phone);
    assert.ok(
      (await actions.submitProfileUpdate({}, form)).errors.phone,
      phone,
    );
    assert.equal(calls.profile.length, 0);
  }
});

test("names support Unicode and punctuation, and optional whitespace is normalized", async () => {
  const { actions, calls } = loadProfileActions();
  const form = profileForm("jiwoo@example.org");
  form.set("firstName", "  Zoë 李  ");
  form.set("lastName", "  O’Neill-Smith  ");
  form.set("organization", "   ");
  form.set("role", "");
  assert.equal((await actions.submitProfileUpdate({}, form)).status, "saved");
  const data = calls.profile[0][1];
  assert.equal(data.firstName, "Zoë 李");
  assert.equal(data.lastName, "O’Neill-Smith");
  assert.equal(data.organization, "");
  assert.equal(data.role, "");
});

test("malformed or empty email blocks both profile and email writes", async () => {
  for (const email of [
    "",
    " ",
    "no-at.example.org",
    "a@",
    "a b@example.org",
    "a@example",
  ]) {
    const { actions, calls } = loadProfileActions();
    const result = await actions.submitProfileUpdate({}, profileForm(email));
    assert.ok(result.errors.email, email);
    assert.equal(calls.profile.length, 0);
    assert.equal(calls.updateUser.length, 0);
  }
});

test("equivalent email case and whitespace do not start a new confirmation", async () => {
  const { actions, calls } = loadProfileActions();
  const result = await actions.submitProfileUpdate(
    {},
    profileForm("  JIWOO@EXAMPLE.ORG  "),
  );
  assert.equal(result.status, "saved");
  assert.equal(calls.profile.length, 1);
  assert.equal(calls.updateUser.length, 0);
});

test("a database failure returns the input and does not start an email change", async () => {
  const { actions, calls } = loadProfileActions({
    profileUpdateError: new Error("mock unavailable"),
  });
  const form = profileForm("new@example.org");
  form.set("firstName", "Keep this input");
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await actions.submitProfileUpdate({}, form);
    assert.equal(result.status, undefined);
    assert.ok(result.errors.form);
    assert.equal(result.fields.firstName, "Keep this input");
    assert.equal(result.fields.email, "new@example.org");
  } finally {
    console.error = originalError;
  }
  assert.equal(calls.profile.length, 0);
  assert.equal(calls.updateUser.length, 0);
});

test("expired or unapproved access stops saving and resending before writes", async () => {
  const { actions, calls } = loadProfileActions({
    accessError: new Error("mock access denied"),
  });
  await assert.rejects(
    actions.submitProfileUpdate({}, profileForm("new@example.org")),
    /mock access denied/,
  );
  await assert.rejects(actions.resendEmailChange(), /mock access denied/);
  assert.equal(calls.profile.length, 0);
  assert.equal(calls.updateUser.length, 0);
  assert.equal(calls.resend.length, 0);
});

test("a submitted user ID and admin flag cannot select another account or grant access", async () => {
  const { actions, calls } = loadProfileActions();
  const form = profileForm("jiwoo@example.org");
  form.set("userId", "other-user");
  form.set("isAdmin", "true");
  assert.equal((await actions.submitProfileUpdate({}, form)).status, "saved");
  assert.equal(calls.profile[0][0], "user-1");
  assert.equal(Object.hasOwn(calls.profile[0][1], "isAdmin"), false);
  assert.equal(Object.hasOwn(calls.profile[0][1], "userId"), false);
});

test("the profile uses shared capability summaries and members keep their limited access", () => {
  const { getCapabilities } = load("../lib/auth/capabilities.ts");
  const fullAdmin = getCapabilities(true);
  const summaryAdmin = getCapabilities(true, "summary");
  assert.equal(fullAdmin.length, 6);
  assert.equal(summaryAdmin.length, 3);
  assert.equal(summaryAdmin[0], fullAdmin[0]);
  assert.deepEqual(getCapabilities(false, "summary"), getCapabilities(false));
  assert.ok(
    !getCapabilities(false, "summary").some(label =>
      /Manage|Create/.test(label),
    ),
  );
});
