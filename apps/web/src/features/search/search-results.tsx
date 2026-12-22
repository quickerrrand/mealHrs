import { SegmentedTabs, type TabItem } from "../discovery/segmented-tabs";

export function SearchResults({ tabs }: Readonly<{ query?: string; tabs: readonly TabItem[] }>) {
  return <SegmentedTabs items={tabs}/>;
}
