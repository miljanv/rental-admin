import { WorkshopWorkOrderScreen } from '@/features/workshop-portal/components/workshop-work-order-screen';

export default async function WorkshopWorkOrderPage({
  params,
}: {
  params: Promise<{ token: string; orderId: string }>;
}) {
  const { token, orderId } = await params;

  return <WorkshopWorkOrderScreen token={token} workOrderId={orderId} />;
}
