import { describe, expect, test } from 'bun:test';
import { previewShabbatRecipeAssignments, getShabbatRecipeIdentity, getSharedShabbatRecipeIds } from './shabbatRecipeSync';
import type { ShabbatPlanSection } from '@/services/shabbatPlanService';

const sections: ShabbatPlanSection[] = ['friday', 'saturday', 'seudah_shlishit'].map((slot, index) => ({
  id: slot, plan_id: 'plan', slot: slot as ShabbatPlanSection['slot'], name: slot,
  sort_order: index, created_at: '',
  recipes: [
    { id: `${slot}-linked`, section_id: slot, recipe_id: 'shared', custom_name: null, assigned_to: 'Before', is_done: false, sort_order: 0, created_at: '' },
    { id: `${slot}-custom`, section_id: slot, recipe_id: null, custom_name: index ? ' Same   dish ' : 'same dish', assigned_to: 'Before', is_done: false, sort_order: 1, created_at: '' },
    { id: `${slot}-other`, section_id: slot, recipe_id: 'other', custom_name: null, assigned_to: 'Other', is_done: false, sort_order: 2, created_at: '' },
  ],
}));

describe('live Shabbat assignee previews', () => {
  test('linked duplicates show each typed value across all three meals without changing saved state', () => {
    const preview = previewShabbatRecipeAssignments(sections, { 'recipe:shared': 'David' });
    expect(preview.map(section => section.recipes[0].assigned_to)).toEqual(['David', 'David', 'David']);
    expect(preview.map(section => section.recipes[2].assigned_to)).toEqual(['Other', 'Other', 'Other']);
    expect(sections[0].recipes[0].assigned_to).toBe('Before');
  });

  test('normalized free-text duplicates synchronize, including clearing the assignee', () => {
    const identity = getShabbatRecipeIdentity(sections[0].recipes[1]);
    expect(identity).toBe('custom:same dish');
    const preview = previewShabbatRecipeAssignments(sections, { 'custom:same dish': '' });
    expect(preview.map(section => section.recipes[1].assigned_to)).toEqual(['', '', '']);
  });

  test('completion updates target every duplicate and exclude unrelated dishes', () => {
    expect(getSharedShabbatRecipeIds(sections, 'friday-linked')).toEqual(['friday-linked', 'saturday-linked', 'seudah_shlishit-linked']);
  });

  test('discarding a draft restores the last saved assignee', () => {
    expect(previewShabbatRecipeAssignments(sections, {}).map(section => section.recipes[0].assigned_to)).toEqual(['Before', 'Before', 'Before']);
  });
});