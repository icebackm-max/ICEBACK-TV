import { createAuthClient } from "https://esm.sh/@neon/auth@0.8.2";

const AUTH_URL = "https://ep-morning-dew-bjhw24ov.neonauth.c-3.eu-west-2.aws.neon.tech/neondb/auth";
const auth = createAuthClient(AUTH_URL);
const $ = (selector) => document.querySelector(selector);
const dialog = $("#auth-dialog");
let mode = "signin";

function showMessage(message, isError = false) {
  const node = $("#auth-message");
  node.textContent = message || "";
  node.style.color = isError ? "#ff9b9b" : "#b9f5d4";
}
function setMode(next) {
  mode = next;
  $("#auth-heading").textContent = mode === "signup" ? "Create your free account" : "Welcome to ICEBACK";
  $("#auth-submit").textContent = mode === "signup" ? "Create free account" : "Sign in";
  $("#auth-mode").textContent = mode === "signup" ? "Already have an account? Sign in" : "Create a free account";
  $("#auth-name-wrap").hidden = mode !== "signup";
  $("#auth-password").autocomplete = mode === "signup" ? "new-password" : "current-password";
  showMessage("");
}
function paintUser(user) {
  const button = $("#open-auth");
  if (user) {
    button.textContent = "Account";
    button.setAttribute("aria-label", "Signed in as " + (user.name || user.email || "ICEBACK user"));
    $("#auth-signout").hidden = false;
    $("#auth-submit").disabled = true;
    $("#auth-submit").textContent = "Signed in";
    showMessage("Signed in as " + (user.name || user.email || "ICEBACK user") + ". All public media remains free.");
  } else {
    button.textContent = "Sign in";
    button.removeAttribute("aria-label");
    $("#auth-signout").hidden = true;
    $("#auth-submit").disabled = false;
    setMode("signin");
  }
}
async function refreshSession() {
  try {
    const result = await auth.getSession();
    if (result?.error) throw result.error;
    paintUser(result?.data?.user || null);
  } catch (error) {
    console.error("ICEBACK session check failed", error);
    paintUser(null);
  }
}
$("#open-auth").addEventListener("click", async () => {
  await refreshSession();
  dialog.showModal();
});
$("#auth-close").addEventListener("click", () => dialog.close());
$("#auth-mode").addEventListener("click", () => setMode(mode === "signin" ? "signup" : "signin"));
$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const name = $("#auth-name").value.trim();
  const submit = $("#auth-submit");
  submit.disabled = true;
  showMessage(mode === "signup" ? "Creating your account…" : "Signing you in…");
  try {
    const result = mode === "signup"
      ? await auth.signUp.email({ email, password, name: name || email.split("@")[0] })
      : await auth.signIn.email({ email, password });
    if (result?.error) throw new Error(result.error.message || "Authentication failed.");
    await refreshSession();
    showMessage(mode === "signup" ? "Account created. Check your email if verification is requested." : "You are signed in.");
  } catch (error) {
    showMessage(error?.message || "Could not complete sign-in. Please try again.", true);
  } finally {
    submit.disabled = false;
  }
});
document.querySelectorAll("[data-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    try {
      showMessage("Opening " + button.dataset.provider + " sign-in…");
      const result = await auth.signIn.social({
        provider: button.dataset.provider,
        callbackURL: window.location.origin + "/"
      });
      if (result?.error) throw new Error(result.error.message || "Social sign-in failed.");
    } catch (error) {
      showMessage(error?.message || "Social sign-in could not start.", true);
    }
  });
});
$("#auth-signout").addEventListener("click", async () => {
  try {
    const result = await auth.signOut();
    if (result?.error) throw result.error;
    paintUser(null);
    showMessage("You have signed out. The website remains free to use.");
  } catch (error) {
    showMessage(error?.message || "Could not sign out. Please retry.", true);
  }
});
setMode("signin");
refreshSession();
