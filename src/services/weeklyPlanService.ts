import { supabase } from '@/integrations/supabase/client';

export interface WeeklyMealPlan {
  id: string;
  user_id: string;
  week_start: string;
  created_at: string;
  updated_at: string;
}

export interface WeeklyPlanSlot {
  id: string;
  plan_id: string;
  day_of_week: number;
  meal_type: 'lunch' | 'dinner';
  meal_id: string | null;
  created_at: string;
}

export interface WeeklySlotRecipe {
  id: string;
  plan_id: string;
  day_of_week: number;
  meal_type: 'lunch' | 'dinner';
  recipe_id: string;
  sort_order: number;
  created_at: string;
}

export interface WeeklyPlanDayNote {
  id: string;
  plan_id: string;
  day_of_week: number;
  note_type: 'lunch' | 'dinner' | 'general';
  content: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

class WeeklyPlanService {
  private noteWrites = new Map<string, Promise<void>>();

  getWeekStart(date: Date = new Date()): string {
    const d = new Date(date);
    d.setDate(d.getDate() - d.getDay());
    return d.toISOString().split('T')[0];
  }

  async getOrCreatePlan(weekStart: string): Promise<WeeklyMealPlan> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data: existing } = await supabase
      .from('weekly_meal_plans')
      .select('*')
      .eq('week_start', weekStart)
      .eq('user_id', user.id)
      .maybeSingle();

    if (existing) return existing as WeeklyMealPlan;

    const { data, error } = await supabase
      .from('weekly_meal_plans')
      .insert({ user_id: user.id, week_start: weekStart } as any)
      .select()
      .single();
    if (error) throw error;
    return data as WeeklyMealPlan;
  }

  async getNotes(planId: string): Promise<WeeklyPlanDayNote[]> {
    // A page opened just after leaving the planner must wait for its flushed saves.
    await Promise.all([...this.noteWrites.entries()]
      .filter(([key]) => key.startsWith(`${planId}:`)).map(([, write]) => write));
    const { data, error } = await supabase
      .from('weekly_plan_day_notes')
      .select('*')
      .eq('plan_id', planId)
      .order('updated_at', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });
    if (error) throw error;
    return (data || []) as WeeklyPlanDayNote[];
  }

  async upsertNote(planId: string, dayOfWeek: number, noteType: 'lunch' | 'dinner' | 'general', content: string): Promise<void> {
    const key = `${planId}:${dayOfWeek}:${noteType}`;
    // Serialize edits of one note so a slow earlier request cannot overwrite a newer one.
    const previous = this.noteWrites.get(key);
    const write = (previous ? previous.catch(() => {}) : Promise.resolve()).then(async () => {
      const { error } = await supabase.from('weekly_plan_day_notes').upsert({
        plan_id: planId,
        day_of_week: dayOfWeek,
        note_type: noteType,
        content,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'plan_id,day_of_week,note_type' });
      if (error) throw error;
    });
    this.noteWrites.set(key, write);
    try {
      await write;
    } finally {
      if (this.noteWrites.get(key) === write) this.noteWrites.delete(key);
    }
  }

  // --- Direct recipe slots ---

  async getSlotRecipes(planId: string): Promise<WeeklySlotRecipe[]> {
    const { data, error } = await supabase
      .from('weekly_slot_recipes')
      .select('*')
      .eq('plan_id', planId)
      .order('sort_order');
    if (error) throw error;
    return (data || []) as WeeklySlotRecipe[];
  }

  async addSlotRecipe(planId: string, dayOfWeek: number, mealType: 'lunch' | 'dinner', recipeId: string, sortOrder: number, id?: string): Promise<void> {
    const { error } = await supabase
      .from('weekly_slot_recipes')
      .insert({ ...(id ? { id } : {}), plan_id: planId, day_of_week: dayOfWeek, meal_type: mealType, recipe_id: recipeId, sort_order: sortOrder } as any);
    if (error) throw error;
  }

  async removeSlotRecipe(id: string): Promise<void> {
    const { error } = await supabase.from('weekly_slot_recipes').delete().eq('id', id);
    if (error) throw error;
  }

  async clearSlotRecipes(planId: string, dayOfWeek: number, mealType: 'lunch' | 'dinner'): Promise<void> {
    const { error } = await supabase
      .from('weekly_slot_recipes')
      .delete()
      .eq('plan_id', planId)
      .eq('day_of_week', dayOfWeek)
      .eq('meal_type', mealType);
    if (error) throw error;
  }
}

export const weeklyPlanService = new WeeklyPlanService();
