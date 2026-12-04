import { WorkshopNewWorkOrderScreen } from '@/features/workshop-portal/components/workshop-work-order-screen';

export default async function WorkshopNewWorkOrderPage({
  params,
}: {
  params: Promise<{ token: string; vehicleId: string }>;
}) {
  const { token, vehicleId } = await params;

  return <WorkshopNewWorkOrderScreen token={token} vehicleId={vehicleId} />;
}
