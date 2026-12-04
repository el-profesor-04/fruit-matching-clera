import { getDashboardData } from "./loader";
import { DashboardClient } from "./components/DashboardClient";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const initialData = await getDashboardData();
  return <DashboardClient initialData={initialData} />;
}
