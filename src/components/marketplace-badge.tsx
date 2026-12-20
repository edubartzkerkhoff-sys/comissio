import { Badge } from "@/components/ui";
import { MARKETPLACES, type Marketplace } from "@/lib/marketplace";

export function MarketplaceBadge({ marketplace }: { marketplace: Marketplace }) {
  return <Badge tone={marketplace === "shopee" ? "amber" : "blue"}>{MARKETPLACES[marketplace].label}</Badge>;
}
