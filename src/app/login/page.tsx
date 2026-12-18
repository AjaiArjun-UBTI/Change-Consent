import demo from "@/lib/demo-users.json";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Ripple</h1>
        <p className="mt-1 text-muted-foreground">Know who depends on your data before you change it.</p>
      </div>
      <LoginForm users={demo.users} />
      <p className="text-xs text-muted-foreground">
        Demo environment: these are real Supabase Auth users with a shared demo password. Every action is authorised
        by the database as that user; there is no client-side impersonation.
      </p>
    </main>
  );
}
