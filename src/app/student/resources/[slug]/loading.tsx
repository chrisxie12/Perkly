import { ResourcePage } from "@/features/resources/components/resource-page";

export default function Loading() {
  return (
    <ResourcePage>
      <div role="status" aria-label="Loading resource" className="mx-auto max-w-2xl">
        <div className="-mx-4 -mt-6 h-80 animate-pulse bg-gradient-to-b from-[#1a1523]/12 to-transparent motion-reduce:animate-none sm:-mx-5 md:mx-0 md:mt-0 md:rounded-[2.25rem] dark:from-white/10" />
        <div className="mt-8 h-40 animate-pulse rounded-[1.75rem] bg-white motion-reduce:animate-none" />
        <div className="mt-6 h-32 animate-pulse rounded-[1.75rem] bg-white motion-reduce:animate-none" />
      </div>
    </ResourcePage>
  );
}
