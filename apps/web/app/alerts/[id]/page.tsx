import { notFound } from "next/navigation";
import { TriagePanel } from "@/components/triage-panel";
import { loadAlerts } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AlertPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = (await loadAlerts()).find((a) => a.alert.id === id);
  if (!item) notFound();
  return <TriagePanel alert={item.alert} label={item.label} />;
}
