/**
 * The Resources pages' warm cream page (charcoal in dark mode). A fixed layer behind the content
 * paints over the app's white page; the top bar and tabs stay above it.
 */
export function ResourcePage({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div aria-hidden className="fixed inset-0 z-0 bg-[#f4f1ea] dark:bg-[#15121c]" />
      <div className="relative z-[1]">{children}</div>
    </>
  );
}
