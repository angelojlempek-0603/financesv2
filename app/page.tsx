import { redirect } from "next/navigation";
import { isAuthed, passwordRequired } from "@/lib/auth";
import Dashboard from "@/components/Dashboard";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!(await isAuthed())) redirect("/login");
  return <Dashboard canLogout={passwordRequired()} />;
}
