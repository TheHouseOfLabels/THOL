import { CustomerProfileView } from "@/components/modules/CustomerProfileView";

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CustomerProfileView customerId={id} />;
}

