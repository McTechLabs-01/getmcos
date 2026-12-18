import { queryOptions } from "@tanstack/react-query";
import { getLatestRelease, getReleases, getSiteContent } from "@/lib/content.functions";

export const contentQuery = (page: string) => queryOptions({
  queryKey: ["site-content", page],
  queryFn: () => getSiteContent({ data: page }),
  staleTime: 30_000,
});

export const releasesQuery = () => queryOptions({
  queryKey: ["releases"],
  queryFn: () => getReleases(),
  staleTime: 30_000,
});

export const latestReleaseQuery = () => queryOptions({
  queryKey: ["releases", "latest"],
  queryFn: () => getLatestRelease(),
  staleTime: 30_000,
});
