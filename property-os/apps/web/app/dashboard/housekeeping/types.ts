import type { Tone } from '../../components/ui';

export interface HKTask {
  id: string;
  task_type: string;
  status: string;
  priority: string;
  title: string;
  notes: string | null;
  due_date: string;
  assigned_to: string | null;
  estimated_cost: number | null;
  actual_cost: number | null;
  vendor: string | null;
  vendor_phone: string | null;
  resolution_notes: string | null;
  blocks_room: boolean;
  room?: { id: string; name: string } | null;
  booking?: { id: string; reference_number: string } | null;
}

export interface StaffMember {
  id: string;
  user_id: string;
  role: string;
  user: { first_name: string; last_name: string };
}

export interface RoomRow {
  id: string;
  name: string;
  floor: string | null;
  room_type?: { name: string };
}

export const STATUS: Record<string, [string, Tone]> = {
  pending: ['To do', 'neutral'],
  in_progress: ['In progress', 'attention'],
  completed: ['Done', 'positive'],
  inspected: ['Checked', 'positive'],
  skipped: ['Skipped', 'neutral'],
};

export const PRIORITIES = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

export const TASK_TYPES = [
  { value: 'checkout_clean', label: 'Clean after check-out' },
  { value: 'checkin_prep', label: 'Get ready for check-in' },
  { value: 'maintenance', label: 'Repair' },
  { value: 'inspection', label: 'Inspection' },
  { value: 'custom', label: 'Other' },
];

export const typeLabel = (t: string) => TASK_TYPES.find((x) => x.value === t)?.label ?? t;

const GROUP: Record<string, number> = { in_progress: 0, pending: 1, completed: 2, inspected: 2, skipped: 3 };
const PRIORITY: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** Started jobs first, then what is still to do by urgency, then finished work. */
export function byNeed(a: HKTask, b: HKTask): number {
  return (GROUP[a.status] ?? 1) - (GROUP[b.status] ?? 1) || (PRIORITY[a.priority] ?? 2) - (PRIORITY[b.priority] ?? 2) || Number(b.blocks_room) - Number(a.blocks_room);
}

export const isOpen = (t: HKTask) => t.status === 'pending' || t.status === 'in_progress';
