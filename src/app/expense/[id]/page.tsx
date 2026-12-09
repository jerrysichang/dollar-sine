import { ExpenseScreen } from "@/components/expense-screen";

export default async function EditExpensePage({ params }: PageProps<"/expense/[id]">) {
  const { id } = await params;
  return <ExpenseScreen expenseId={id} />;
}
