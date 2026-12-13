import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The purple header every student screen starts with (Home, Chats, Notifications, Friends,
 * Campus, Post): back button, a big Fraunces title, actions on the right, and anything below
 * it (search, filters) inside the purple. It runs edge to edge on phones, under the status bar.
 */
export function ScreenHeader({
  title,
  sub,
  back,
  actions,
  children,
  className,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  back?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "theme-fixed -mx-4 mb-4 rounded-b-[1.75rem] bg-blue-900 px-4 pt-[calc(env(safe-area-inset-top)+0.625rem)] pb-4 text-white sm:-mx-5 sm:px-5 md:mx-0 md:rounded-[1.75rem] md:pt-4",
        className,
      )}
    >
      <div className="flex min-h-12 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          {back && (
            <Link href={back} aria-label="Back" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-2xl hover:bg-white/10">
              <ArrowLeft className="size-6" aria-hidden />
            </Link>
          )}
          <div className="min-w-0">
            {typeof title === "string" ? (
              <h1 className="truncate font-serif text-[2rem] leading-tight font-black tracking-[-0.03em]">{title}</h1>
            ) : (
              title
            )}
            {sub && <p className="truncate text-sm text-blue-200">{sub}</p>}
          </div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      {children && <div className="mt-3 flex flex-col gap-3">{children}</div>}
    </header>
  );
}

/** A square action button on the purple header (new chat, search). */
export function HeaderAction({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Link href={href} aria-label={label} className="press grid size-11 place-items-center rounded-[0.875rem] bg-blue-800 text-white">
      {children}
    </Link>
  );
}

/** Filter or tab pills on the purple header: the open one is lime. */
export function HeaderPills({ label, items }: { label: string; items: { href: string; label: string; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          aria-current={it.on ? "page" : undefined}
          className={cn(
            "press shrink-0 rounded-full px-4 py-2 text-sm font-extrabold",
            it.on ? "bg-lime-400 text-ink-900" : "bg-blue-800 text-white",
          )}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/** White search pill inside a purple header. Submits as ?q= to the same page. */
export function HeaderSearch({
  action,
  placeholder,
  defaultValue,
  name = "q",
  hidden,
}: {
  action: string;
  placeholder: string;
  defaultValue?: string;
  name?: string;
  hidden?: Record<string, string>;
}) {
  return (
    <form role="search" action={action}>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="sr-only" htmlFor={`${action}-search`}>
        {placeholder}
      </label>
      <input
        id={`${action}-search`}
        name={name}
        type="search"
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete="off"
        maxLength={60}
        className="h-12 w-full rounded-full bg-white px-5 text-base text-ink-900 outline-none placeholder:text-ink-600 focus-visible:ring-4 focus-visible:ring-lime-400"
      />
    </form>
  );
}
