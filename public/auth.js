import { createAuthClient } from "https://esm.sh/@neon/auth@0.8.2";

const AUTH_URL = "https://ep-morning-dew-bjhw24ov.neonauth.c-3.eu-west-2.aws.neon.tech/neondb/auth";
const auth = createAuthClient(AUTH_URL);
const $ = (selector) => document.querySelector(selector);
const gate = $("#auth-gate");
const app = $("#app-shell");
const form = $("#auth-form");
const submit = $("#auth-submit");
let mode = "signin";
let busy = false;

function message(text, error = false) {
  const node = $("#auth-message");
  node.textContent = text || "";
  node.classList.toggle("error", Boolean(error));
}
function setMode(next) {
  mode = next;
  $("#tab-signin").classList.toggle("active", mode === "signin");
  $("#tab-signup").classList.toggle("active", mode === "signup");
  $("#auth-name-wrap").hidden = mode !== "signup";
  $("#auth-heading").textContent = mode === "signup" ? "Create your account." : "Welcome back.";
  $("#auth-subheading").textContent = mode === "signup"
    ? "Create a free ICEBACK account to enter your media space."
    : "Sign in to continue to ICEBACK MEDIA.";
  submit.querySelector("span").textContent = mode === "signup" ? "Create free account" : "Sign in securely";
  $("#auth-password").autocomplete = mode === "signup" ? "new-password" : "current-password";
  message("Your account is free. No subscription required.");
}
function setBusy(value) {
  busy = value;
  submit.disabled = value;
  submit.querySelector("span").textContent = value
    ? (mode === "signup" ? "Creating account…" : "Signing in…")
    : (mode === "signup" ? "Create free account" : "Sign in securely");
}
function enterApp(user) {
  gate.hidden = true;
  app.hidden = false;
  document.body.classList.remove("auth-loading");
  const accountName = String(user?.name || user?.email?.split("@")[0] || "Member").trim();
  $("#top-name").textContent = accountName.slice(0, 22);
  $("#avatar-initials").textContent = accountName.charAt(0).toUpperCase() || "M";
  $("#app-year").textContent = new Date().getFullYear();
  window.dispatchEvent(new CustomEvent("iceback:authenticated", { detail: { user } }));
}
function showGate() {
  app.hidden = true;
  gate.hidden = false;
}
let restoring = false;
async function getCurrentUser() {
  const result = await auth.getSession();
  if (result?.error) throw new Error(result.error.message || "Could not verify your session.");
  const data = result?.data;
  return data?.user || data?.session?.user || data?.session?.data?.user || null;
}
async function restoreSession({ quiet = false } = {}) {
  if (restoring) return;
  restoring = true;
  try {
    let user = await getCurrentUser();
    // A just-created/sign-in session can take a moment to become readable.
    if (!user) {
      await new Promise(resolve => setTimeout(resolve, 700));
      user = await getCurrentUser();
    }
    if (user) enterApp(user);
    else if (!quiet) showGate();
  } catch (error) {
    if (!quiet) {
      showGate();
      message(error?.message || "Could not check your account. Check that cookies are enabled, then sign in again.", true);
    }
  } finally {
    restoring = false;
  }
}
$("#tab-signin").addEventListener("click", () => setMode("signin"));
$("#tab-signup").addEventListener("click", () => setMode("signup"));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const name = $("#auth-name").value.trim();
  setBusy(true);
  message(mode === "signup" ? "Creating your free account…" : "Checking your sign-in…");
  try {
    const result = mode === "signup"
      ? await auth.signUp.email({ email, password, name: name || email.split("@")[0] })
      : await auth.signIn.email({ email, password });
    if (result?.error) throw new Error(result.error.message || "Authentication failed.");
    if (result?.data?.redirect) return;
    const user = result?.data?.user || await getCurrentUser();
    if (user) {
      enterApp(user);
    } else if (mode === "signup") {
      setMode("signin");
      $("#auth-email").value = email;
      message("Your account was created. Sign in now to continue. If Neon asks for email verification, check your inbox first.");
    } else {
      throw new Error("Sign-in returned no active session. Please try again.");
    }
  } catch (error) {
    message(error?.message || "Could not complete sign-in. Please check your details and retry.", true);
  } finally {
    setBusy(false);
  }
});

document.querySelectorAll("[data-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    message("Connecting to " + button.dataset.provider + "…");
    try {
      const result = await auth.signIn.social({
        provider: button.dataset.provider,
        callbackURL: window.location.origin + "/"
      });
      if (result?.error) throw new Error(result.error.message || "Social sign-in failed.");
    } catch (error) {
      message(error?.message || "Social sign-in could not start. Please retry.", true);
      setBusy(false);
    }
  });
});

async function signOut() {
  try {
    const result = await auth.signOut();
    if (result?.error) throw new Error(result.error.message || "Could not sign out.");
    showGate();
    setMode("signin");
    $("#auth-password").value = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (error) {
    window.alert(error?.message || "Could not sign out. Please retry.");
  }
}
$("#header-signout").addEventListener("click", signOut);
$("#settings-signout").addEventListener("click", signOut);

setMode("signin");
restoreSession();
// Re-check when users return to the tab or restore the app from the background.
window.addEventListener("pageshow", () => restoreSession({ quiet: true }));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") restoreSession({ quiet: true });
});
