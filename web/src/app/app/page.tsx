import { redirect } from "next/navigation";
import { hasSession } from "@/lib/server/auth";
import { Home } from "./home";

export default async function AppPage() {
  if (!(await hasSession())) redirect("/login");
  return <Home />;
}
