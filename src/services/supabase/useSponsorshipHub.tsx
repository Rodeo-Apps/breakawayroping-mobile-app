import { useCallback, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import type {
  T_SPONSOR_OPPORTUNITY,
  T_SPONSORSHIP_CONTRACT,
  T_SPONSORSHIP_DELIVERABLE,
  T_SPONSORSHIP_PROPOSAL,
} from "./sponsorshipTypes";

export function useSponsorshipHub(riderId: string | undefined) {
  const [contracts, setContracts] = useState<T_SPONSORSHIP_CONTRACT[]>([]);
  const [deliverables, setDeliverables] = useState<T_SPONSORSHIP_DELIVERABLE[]>(
    [],
  );
  const [opportunities, setOpportunities] = useState<T_SPONSOR_OPPORTUNITY[]>([]);
  const [proposals, setProposals] = useState<T_SPONSORSHIP_PROPOSAL[]>([]);
  const [loading, setLoading] = useState(true);

  const loadContracts = useCallback(async (): Promise<T_SPONSORSHIP_CONTRACT[]> => {
    if (!riderId) return [];
    const { data, error } = await supabase
      .from("sponsorship_contracts")
      .select("*")
      .eq("rider_id", riderId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return (data as T_SPONSORSHIP_CONTRACT[]) || [];
  }, [riderId]);

  const loadDeliverablesForContracts = useCallback(
    async (contractIds: string[]): Promise<T_SPONSORSHIP_DELIVERABLE[]> => {
      if (contractIds.length === 0) return [];
      const { data, error } = await supabase
        .from("sponsorship_deliverables")
        .select("*, contract:contract_id(sponsor_name)")
        .in("contract_id", contractIds)
        .order("due_date", { ascending: true });

      if (error) throw error;
      return (data as T_SPONSORSHIP_DELIVERABLE[]) || [];
    },
    [],
  );

  const loadOpportunities = useCallback(async () => {
    const { data, error } = await supabase
      .from("sponsor_opportunities")
      .select("*")
      .eq("status", "active")
      .order("created_at", { ascending: false });

    if (error) throw error;
    setOpportunities((data as T_SPONSOR_OPPORTUNITY[]) || []);
  }, []);

  const loadProposals = useCallback(async () => {
    if (!riderId) {
      setProposals([]);
      return;
    }
    const { data, error } = await supabase
      .from("sponsorship_proposals")
      .select("*")
      .eq("rider_id", riderId)
      .order("submitted_at", { ascending: false });

    if (error) throw error;
    setProposals((data as T_SPONSORSHIP_PROPOSAL[]) || []);
  }, [riderId]);

  const refresh = useCallback(async () => {
    if (!riderId) {
      setContracts([]);
      setDeliverables([]);
      setOpportunities([]);
      setProposals([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const c = await loadContracts();
      setContracts(c);
      const ids = c.map((x) => x.id);
      const d = await loadDeliverablesForContracts(ids);
      setDeliverables(d);
      await loadOpportunities();
      await loadProposals();
    } catch (e) {
      console.error("Sponsorship hub load error:", e);
    } finally {
      setLoading(false);
    }
  }, [
    riderId,
    loadContracts,
    loadDeliverablesForContracts,
    loadOpportunities,
    loadProposals,
  ]);

  const dashboardStats = useMemo(() => {
    const activeContracts = contracts.filter((c) => c.status === "active").length;
    const totalValue = contracts
      .filter((c) => c.status === "active")
      .reduce((sum, c) => sum + c.contract_value_cents, 0);
    const upcomingDeliverables = deliverables.filter(
      (d) =>
        d.status === "pending" &&
        new Date(d.due_date) <=
          new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    ).length;
    const pendingProposals = proposals.filter((p) => p.status === "pending")
      .length;

    return {
      activeContracts,
      totalValue,
      upcomingDeliverables,
      pendingProposals,
    };
  }, [contracts, deliverables, proposals]);

  const submitProposal = useCallback(
    async (params: {
      opportunity: T_SPONSOR_OPPORTUNITY;
      title: string;
      description: string;
      requestedValueDollars: number;
    }) => {
      if (!riderId) throw new Error("Not signed in");
      const { error } = await supabase.from("sponsorship_proposals").insert({
        rider_id: riderId,
        sponsor_opportunity_id: params.opportunity.id,
        sponsor_name: params.opportunity.sponsor_name,
        sponsor_industry: params.opportunity.sponsor_industry,
        proposal_title: params.title,
        proposal_description: params.description,
        requested_value_cents: Math.round(params.requestedValueDollars * 100),
        proposed_deliverables: [],
      });
      if (error) throw error;
      await loadProposals();
    },
    [riderId, loadProposals],
  );

  return {
    contracts,
    deliverables,
    opportunities,
    proposals,
    loading,
    dashboardStats,
    refresh,
    submitProposal,
  };
}
