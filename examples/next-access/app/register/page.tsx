import { RegisterPage } from "@asafarim/app-auth/pages";
import { safeReturnPath } from "@asafarim/app-auth/server";

export default async function Page({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return <RegisterPage appName="Example Reports" returnTo={safeReturnPath((await searchParams).returnTo)} />;
}
