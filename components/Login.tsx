"use client";

import { useState } from "react";

export default function Login() {
  const [error, setError] = useState("");
  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault();
      const password = new FormData(e.currentTarget).get("password");
      const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      if (response.ok) location.reload();
      else setError((await response.json()).error);
    }}>
      <h1>Agent analytics</h1>
      <label>Dashboard password<input name="password" type="password" autoComplete="current-password" required autoFocus /></label>
      {error && <p role="alert">{error}</p>}
      <button>Sign in</button>
    </form>
  );
}
