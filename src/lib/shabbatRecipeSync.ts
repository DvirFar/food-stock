import type { ShabbatPlanSection, ShabbatSectionRecipe } from '@/services/shabbatPlanService';

type RecipeIdentity = Pick<ShabbatSectionRecipe, 'recipe_id' | 'custom_name'>;
type SharedRecipeState = Pick<ShabbatSectionRecipe, 'is_done' | 'assigned_to'>;

/** Linked recipes use their stable ID; free-text dishes match by normalized name. */
export const getShabbatRecipeIdentity = (recipe: RecipeIdentity): string | null => {
  if (recipe.recipe_id) return `recipe:${recipe.recipe_id}`;

  const customName = recipe.custom_name
    ?.trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('he-IL');

  return customName ? `custom:${customName}` : null;
};

const getMatchingRecipes = (sections: ShabbatPlanSection[], recipe: RecipeIdentity) => {
  const identity = getShabbatRecipeIdentity(recipe);
  if (!identity) return [];

  return sections
    .flatMap(section => section.recipes)
    .filter(entry => getShabbatRecipeIdentity(entry) === identity);
};

export const getSharedShabbatRecipeIds = (
  sections: ShabbatPlanSection[],
  recipeEntryId: string,
): string[] => {
  const target = sections
    .flatMap(section => section.recipes)
    .find(entry => entry.id === recipeEntryId);

  return target ? getMatchingRecipes(sections, target).map(entry => entry.id) : [];
};

export const getSharedShabbatRecipeState = (
  sections: ShabbatPlanSection[],
  recipe: RecipeIdentity,
): SharedRecipeState => {
  const matches = getMatchingRecipes(sections, recipe);

  return {
    is_done: matches.some(entry => entry.is_done),
    assigned_to: matches.find(entry => entry.assigned_to.trim())?.assigned_to ?? '',
  };
};

/** Project unsaved assignee edits onto every occurrence without changing saved state. */
export const previewShabbatRecipeAssignments = (
  sections: ShabbatPlanSection[],
  drafts: Record<string, string>,
): ShabbatPlanSection[] => sections.map(section => ({
  ...section,
  recipes: section.recipes.map(entry => {
    const identity = getShabbatRecipeIdentity(entry);
    const assignedTo = identity ? drafts[identity] : undefined;
    return assignedTo === undefined ? entry : { ...entry, assigned_to: assignedTo };
  }),
}));

/** Reconcile older duplicates as soon as a plan is loaded. */
export const synchronizeShabbatRecipes = (
  sections: ShabbatPlanSection[],
): ShabbatPlanSection[] => {
  const groups = new Map<string, ShabbatSectionRecipe[]>();

  sections.forEach(section => {
    section.recipes.forEach(entry => {
      const identity = getShabbatRecipeIdentity(entry);
      if (!identity) return;
      groups.set(identity, [...(groups.get(identity) ?? []), entry]);
    });
  });

  const sharedStates = new Map<string, SharedRecipeState>();
  groups.forEach((entries, identity) => {
    sharedStates.set(identity, {
      is_done: entries.some(entry => entry.is_done),
      assigned_to: entries.find(entry => entry.assigned_to.trim())?.assigned_to ?? '',
    });
  });

  return sections.map(section => ({
    ...section,
    recipes: section.recipes.map(entry => {
      const identity = getShabbatRecipeIdentity(entry);
      const sharedState = identity ? sharedStates.get(identity) : undefined;
      if (!sharedState) return entry;
      if (entry.is_done === sharedState.is_done && entry.assigned_to === sharedState.assigned_to) {
        return entry;
      }
      return { ...entry, ...sharedState };
    }),
  }));
};
