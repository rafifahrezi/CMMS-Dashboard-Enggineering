import { redirect } from "next/navigation";

export default function MaintenancePlansPage() {
  redirect("/maintenance/templates?status=PUBLISHED");
}
