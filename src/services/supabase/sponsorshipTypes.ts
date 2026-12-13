export type T_SPONSORSHIP_CONTRACT = {
  id: string;
  sponsor_name: string;
  sponsor_logo_url?: string;
  sponsor_industry?: string;
  contract_value_cents: number;
  contract_start_date: string;
  contract_end_date: string;
  status: string;
  payment_schedule: string;
};

export type T_SPONSORSHIP_DELIVERABLE = {
  id: string;
  contract_id: string;
  deliverable_name: string;
  deliverable_type: string;
  due_date: string;
  status: string;
  quantity_required: number;
  quantity_completed: number;
  contract?: { sponsor_name: string };
};

export type T_SPONSOR_OPPORTUNITY = {
  id: string;
  sponsor_name: string;
  sponsor_logo_url?: string;
  sponsor_industry?: string;
  opportunity_title: string;
  description?: string;
  value_range_min_cents: number;
  value_range_max_cents: number;
  requirements: string[];
  status: string;
};

export type T_SPONSORSHIP_PROPOSAL = {
  id: string;
  sponsor_name: string;
  proposal_title: string;
  requested_value_cents: number;
  status: string;
  submitted_at: string;
  responded_at?: string;
};
