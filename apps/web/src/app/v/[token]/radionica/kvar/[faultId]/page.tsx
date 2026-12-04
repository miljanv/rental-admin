import { WorkshopFaultScreen } from '@/features/workshop-portal/components/workshop-fault-screen';

export default async function WorkshopFaultPage({
  params,
}: {
  params: Promise<{ token: string; faultId: string }>;
}) {
  const { token, faultId } = await params;

  return <WorkshopFaultScreen token={token} faultId={faultId} />;
}
