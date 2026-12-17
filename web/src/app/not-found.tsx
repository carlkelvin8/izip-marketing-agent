import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-3 p-6">
      <h1>This page does not exist</h1>
      <p className="text-soft">The address may be mistyped, or the item was deleted.</p>
      <Link href="/app" className="font-semibold text-lagoon underline">
        Go to the command center
      </Link>
    </main>
  );
}
