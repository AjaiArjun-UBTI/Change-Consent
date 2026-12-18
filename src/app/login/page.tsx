import demo from "@/lib/demo-users.json";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-sidebar px-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <svg width="36" height="36" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="3.2" fill="#5CC8D2" />
            <circle cx="14" cy="14" r="7.5" fill="none" stroke="#5CC8D2" strokeWidth="1.6" opacity=".75" />
            <circle cx="14" cy="14" r="12" fill="none" stroke="#5CC8D2" strokeWidth="1.4" opacity=".4" />
          </svg>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Ripple</h1>
        </div>
        <p className="text-[#c9ced6]">Know who depends on your data before you change it.</p>
        <LoginForm users={demo.users} />
        <p className="text-xs text-[#aeb5c0]">
          Demo environment: these are real Supabase Auth users with a shared demo password. Every action is authorised
          by the database as that user; there is no client-side impersonation.
        </p>
      </div>
    </main>
  );
}
