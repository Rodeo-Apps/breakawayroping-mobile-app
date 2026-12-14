/**
 * Coach AI Feedback Service
 * Allows coaches to flag when AI analysis seems wrong
 * Builds eval set passively from real usage
 */

import { supabase } from "@/lib/supabase";

export type FeedbackType = 'disagree' | 'wrong_fault' | 'missed_fault' | 'correct' | 'unsure';

export interface FaultFeedback {
  id: string;
  team_id: string;
  batch_id: string;
  fault_code: string;
  coach_user_id: string;
  ai_prevalence_count?: number;
  ai_occurrence_count?: number;
  taxonomy_version: number;
  feedback_type: FeedbackType;
  coach_comment?: string;
  created_at: string;
  was_reviewed: boolean;
  model_version?: string;
}

export interface SubmitFeedbackParams {
  teamId: string;
  batchId: string;
  faultCode: string;
  feedbackType: FeedbackType;
  coachComment?: string;
  aiPrevalenceCount?: number;
  aiOccurrenceCount?: number;
  taxonomyVersion?: number;
  modelVersion?: string;
}

/**
 * Submit feedback on a specific fault detection
 */
export async function submitFaultFeedback(params: SubmitFeedbackParams): Promise<{
  success: boolean;
  feedbackId?: string;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('submit_fault_feedback', {
      p_team_id: params.teamId,
      p_batch_id: params.batchId,
      p_fault_code: params.faultCode,
      p_feedback_type: params.feedbackType,
      p_coach_comment: params.coachComment || null,
      p_ai_prevalence_count: params.aiPrevalenceCount || null,
      p_ai_occurrence_count: params.aiOccurrenceCount || null,
      p_taxonomy_version: params.taxonomyVersion ?? 1,
      p_model_version: params.modelVersion || null,
    });

    if (error) {
      console.error('Error submitting feedback:', error);
      return { success: false, error: error.message };
    }

    return {
      success: data.success,
      feedbackId: data.feedback_id,
      error: data.error,
    };
  } catch (err) {
    console.error('Failed to submit feedback:', err);
    return { 
      success: false, 
      error: err instanceof Error ? err.message : 'Unknown error' 
    };
  }
}

/**
 * Get coach's feedback for a specific batch
 */
export async function getBatchFeedback(
  teamId: string,
  batchId: string
): Promise<FaultFeedback[]> {
  try {
    const { data, error } = await supabase
      .from('coach_fault_feedback')
      .select('*')
      .eq('team_id', teamId)
      .eq('batch_id', batchId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching batch feedback:', error);
      return [];
    }

    return data || [];
  } catch (err) {
    console.error('Failed to fetch batch feedback:', err);
    return [];
  }
}

/**
 * Check if coach has already given feedback on a specific fault
 */
export async function hasFeedbackForFault(
  teamId: string,
  batchId: string,
  faultCode: string
): Promise<FaultFeedback | null> {
  try {
    const { data, error } = await supabase
      .from('coach_fault_feedback')
      .select('*')
      .eq('team_id', teamId)
      .eq('batch_id', batchId)
      .eq('fault_code', faultCode)
      .maybeSingle();

    if (error) {
      console.error('Error checking feedback:', error);
      return null;
    }

    return data;
  } catch (err) {
    console.error('Failed to check feedback:', err);
    return null;
  }
}
