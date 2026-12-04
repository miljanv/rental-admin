import { WorkshopVehicleScreen } from '@/features/workshop-portal/components/workshop-vehicle-screen';

export default async function WorkshopVehiclePage({
  params,
}: {
  params: Promise<{ token: string; vehicleId: string }>;
}) {
  const { token, vehicleId } = await params;

  return <WorkshopVehicleScreen token={token} vehicleId={vehicleId} />;
}
