import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronRight, ChevronLeft, CalendarDays } from 'lucide-react';
import { shabbatPlanService, ShabbatPlanSection } from '@/services/shabbatPlanService';
import { getShabbatRecipeIdentity, getSharedShabbatRecipeIds, getSharedShabbatRecipeState, previewShabbatRecipeAssignments, synchronizeShabbatRecipes } from '@/lib/shabbatRecipeSync';
import { recipeService } from '@/services/recipeService';
import { productService } from '@/services/productService';
import { Recipe, Product, RecipeIngredient } from '@/types';
import { ShabbatMealCard } from '@/components/shabbat/ShabbatMealCard';
import { ShabbatExtraRecipes } from '@/components/shabbat/ShabbatExtraRecipes';
import { DishWashingTable } from '@/components/shabbat/DishWashingTable';
import { SlotPreviewDialog } from '@/components/SlotPreviewDialog';
import { ConfirmDeleteDialog } from '@/components/ConfirmDeleteDialog';
import { useConfirmDelete } from '@/hooks/useConfirmDelete';
import { toast } from 'sonner';


const ShabbatPlan = () => {
  const [currentFriday, setCurrentFriday] = useState(() => shabbatPlanService.getWeekFriday());
  const [planId, setPlanId] = useState<string | null>(null);
  const [sections, setSections] = useState<ShabbatPlanSection[]>([]);
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, string>>({});
  const [extraRecipes, setExtraRecipes] = useState<any[]>([]);
  const [dishAssignments, setDishAssignments] = useState<Record<string, string>>({});
  const [allRecipes, setAllRecipes] = useState<Recipe[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [dishTimers, setDishTimers] = useState<Record<string, ReturnType<typeof setTimeout>>>({});
  const [previewSlot, setPreviewSlot] = useState<'friday' | 'saturday' | 'seudah_shlishit' | null>(null);

  const displayedSections = useMemo(() => previewShabbatRecipeAssignments(sections, assignmentDrafts), [sections, assignmentDrafts]);
  const fridaySections = useMemo(() => displayedSections.filter(s => s.slot === 'friday'), [displayedSections]);
  const saturdaySections = useMemo(() => displayedSections.filter(s => s.slot === 'saturday'), [displayedSections]);
  const seudahShlishitSections = useMemo(() => displayedSections.filter(s => s.slot === 'seudah_shlishit'), [displayedSections]);

  const loadedFridayRef = useRef<string | null>(null);
  const loadData = useCallback(async (friday: string) => {
    // Only show the full-page spinner when switching weeks; refreshes after edits are silent
    if (loadedFridayRef.current !== friday) setLoading(true);
    try {
      const [plan, recipesData, productsData] = await Promise.all([
        shabbatPlanService.getOrCreatePlan(friday),
        recipeService.getAll(),
        productService.getAll(),
      ]);
      setPlanId(plan.id);
      setAllRecipes(recipesData);
      setProducts(productsData);

      const [secs, extras, dishes] = await Promise.all([
        shabbatPlanService.getSections(plan.id),
        shabbatPlanService.getExtraRecipes(plan.id),
        shabbatPlanService.getDishAssignments(plan.id),
      ]);
      setSections(synchronizeShabbatRecipes(secs));
      setExtraRecipes(extras);
      const dishMap: Record<string, string> = {};
      dishes.forEach(d => { dishMap[`${d.round}-${d.sink}`] = d.person; });
      setDishAssignments(dishMap);
      loadedFridayRef.current = friday;
    } catch (e) {
      console.error('Failed to load shabbat plan:', e);
      toast.error('שגיאה בטעינת תכנון שבת');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(currentFriday); }, [currentFriday, loadData]);
  useEffect(() => { setAssignmentDrafts({}); }, [currentFriday]);
  useEffect(() => { return () => { Object.values(dishTimers).forEach(clearTimeout); }; }, [dishTimers]);

  // "סעודה שלישית" is a single flat list — make sure it always has one container section
  useEffect(() => {
    if (loading || !planId || seudahShlishitSections.length > 0) return;
    shabbatPlanService
      .addSection(planId, 'seudah_shlishit', 'סעודה שלישית', 0)
      .then(() => loadData(currentFriday))
      .catch(() => {});
  }, [loading, planId, seudahShlishitSections.length, currentFriday, loadData]);

  const navigateWeek = (direction: number) => {
    const d = new Date(currentFriday + 'T00:00:00');
    d.setDate(d.getDate() + direction * 7);
    setCurrentFriday(shabbatPlanService.getWeekFriday(d));
  };

  const handleAddSection = async (slot: string, name: string, sortOrder: number) => {
    if (!planId) return;
    const id = crypto.randomUUID();
    const newSection: ShabbatPlanSection = { id, plan_id: planId, slot: slot as ShabbatPlanSection['slot'], name, sort_order: sortOrder, created_at: new Date().toISOString(), recipes: [] };
    setSections(prev => [...prev, newSection]);
    try {
      await shabbatPlanService.addSection(planId, slot, name, sortOrder, id);
    } catch {
      toast.error('שגיאה בהוספת חלק');
      setSections(prev => prev.filter(s => s.id !== id));
    }
  };

  const handleDeleteSection = async (sectionId: string) => {
    const snapshot = sections;
    setSections(prev => prev.filter(s => s.id !== sectionId));
    try {
      await shabbatPlanService.deleteSection(sectionId);
    } catch {
      toast.error('שגיאה במחיקת חלק');
      setSections(snapshot);
    }
  };

  const handleAddRecipe = async (sectionId: string, recipeId: string | null, sortOrder: number, customName?: string) => {
    const id = crypto.randomUUID();
    const identity = { recipe_id: recipeId, custom_name: recipeId ? null : (customName || '').trim() };
    const sharedState = getSharedShabbatRecipeState(sections, identity);
    const entry = {
      id, section_id: sectionId, ...identity,
      sort_order: sortOrder, ...sharedState, created_at: new Date().toISOString(),
      recipe: recipeId ? allRecipes.find(r => r.id === recipeId) : undefined,
    };
    setSections(prev => prev.map(s => s.id === sectionId ? { ...s, recipes: [...s.recipes, entry] } : s));
    try {
      await shabbatPlanService.addRecipeToSection(sectionId, recipeId, sortOrder, customName, id, sharedState);
    } catch {
      toast.error('שגיאה בהוספת מתכון');
      setSections(prev => prev.map(s => ({ ...s, recipes: s.recipes.filter(r => r.id !== id) })));
    }
  };

  const handleRemoveRecipe = async (recipeEntryId: string) => {
    const snapshot = sections;
    setSections(prev => prev.map(s => ({ ...s, recipes: s.recipes.filter(r => r.id !== recipeEntryId) })));
    try {
      await shabbatPlanService.removeRecipeFromSection(recipeEntryId);
    } catch {
      toast.error('שגיאה בהסרת מתכון');
      setSections(snapshot);
    }
  };

  const handleRecipeAssignmentChange = (recipeEntryId: string, assignedTo: string) => {
    const entry = sections.flatMap(section => section.recipes).find(recipe => recipe.id === recipeEntryId);
    if (!entry) return;
    const identity = getShabbatRecipeIdentity(entry);
    if (!identity) return;
    setAssignmentDrafts(prev => ({ ...prev, [identity]: assignedTo }));
  };

  const handleUpdateRecipe = async (recipeEntryId: string, updates: { is_done?: boolean; assigned_to?: string }) => {
    const snapshot = sections;
    const sharedRecipeIds = getSharedShabbatRecipeIds(sections, recipeEntryId);
    const idsToUpdate = sharedRecipeIds.length > 0 ? sharedRecipeIds : [recipeEntryId];

    setSections(prev => prev.map(s => ({
      ...s,
      recipes: s.recipes.map(r => idsToUpdate.includes(r.id) ? { ...r, ...updates } : r),
    })));
    if (updates.assigned_to !== undefined) {
      const entry = sections.flatMap(section => section.recipes).find(recipe => recipe.id === recipeEntryId);
      const identity = entry ? getShabbatRecipeIdentity(entry) : null;
      if (identity) setAssignmentDrafts(prev => {
        const next = { ...prev };
        delete next[identity];
        return next;
      });
    }
    try {
      await shabbatPlanService.updateSectionRecipes(idsToUpdate, updates);
    } catch {
      toast.error('שגיאה בעדכון מתכון');
      setSections(snapshot);
    }
  };

  const handleReorderSections = async (sectionIds: string[]) => {
    setSections(prev => {
      const map = new Map(prev.map(s => [s.id, s]));
      const reordered = sectionIds.map(id => map.get(id)!).filter(Boolean);
      const rest = prev.filter(s => !sectionIds.includes(s.id));
      return [...reordered, ...rest].map((s, i) =>
        sectionIds.includes(s.id) ? { ...s, sort_order: sectionIds.indexOf(s.id) } : s
      ).sort((a, b) => a.sort_order - b.sort_order);
    });
    try {
      await shabbatPlanService.reorderSections(sectionIds);
    } catch {
      toast.error('שגיאה בשינוי הסדר');
      await loadData(currentFriday);
    }
  };

  const handleReorderRecipes = async (sectionId: string, recipeEntryIds: string[]) => {
    setSections(prev => prev.map(s => s.id !== sectionId ? s : {
      ...s,
      recipes: recipeEntryIds.map(id => s.recipes.find(r => r.id === id)!).filter(Boolean),
    }));
    try {
      await shabbatPlanService.reorderSectionRecipes(recipeEntryIds);
    } catch {
      toast.error('שגיאה בשינוי הסדר');
      await loadData(currentFriday);
    }
  };

  const handleAddExtraRecipe = async (recipeId: string | null, customName?: string) => {
    if (!planId) return;
    const id = crypto.randomUUID();
    const entry = {
      id, plan_id: planId, recipe_id: recipeId, custom_name: recipeId ? null : (customName || '').trim(),
      sort_order: extraRecipes.length, is_done: false, assigned_to: '', created_at: new Date().toISOString(),
      recipe: recipeId ? allRecipes.find(r => r.id === recipeId) : undefined,
    };
    setExtraRecipes(prev => [...prev, entry]);
    try {
      await shabbatPlanService.addExtraRecipe(planId, recipeId, entry.sort_order, customName, id);
    } catch {
      toast.error('שגיאה בהוספת מתכון');
      setExtraRecipes(prev => prev.filter(r => r.id !== id));
    }
  };

  const handleRemoveExtraRecipe = async (id: string) => {
    if (!planId) return;
    const snapshot = extraRecipes;
    setExtraRecipes(prev => prev.filter(r => r.id !== id));
    try {
      await shabbatPlanService.removeExtraRecipe(id);
    } catch {
      toast.error('שגיאה בהסרת מתכון');
      setExtraRecipes(snapshot);
    }
  };

  const handleUpdateExtraRecipe = async (id: string, updates: { is_done?: boolean; assigned_to?: string }) => {
    setExtraRecipes(prev => prev.map(r => r.id === id ? { ...r, ...updates } : r));
    try {
      await shabbatPlanService.updateExtraRecipe(id, updates);
    } catch {
      toast.error('שגיאה בעדכון מתכון');
      if (planId) setExtraRecipes(await shabbatPlanService.getExtraRecipes(planId));
    }
  };

  const {
    requestConfirm: requestDeleteSection,
    confirm: confirmDeleteSection,
    cancel: cancelDeleteSection,
    isOpen: isOpenDeleteSection,
  } = useConfirmDelete<string>(handleDeleteSection);

  const {
    requestConfirm: requestRemoveRecipe,
    confirm: confirmRemoveRecipe,
    cancel: cancelRemoveRecipe,
    isOpen: isOpenRemoveRecipe,
  } = useConfirmDelete<string>(handleRemoveRecipe);

  const {
    requestConfirm: requestRemoveExtraRecipe,
    confirm: confirmRemoveExtraRecipe,
    cancel: cancelRemoveExtraRecipe,
    isOpen: isOpenRemoveExtraRecipe,
  } = useConfirmDelete<string>(handleRemoveExtraRecipe);


  const handleDishChange = (round: string, sink: number, person: string) => {
    const key = `${round}-${sink}`;
    setDishAssignments(prev => ({ ...prev, [key]: person }));
    if (dishTimers[key]) clearTimeout(dishTimers[key]);
    const timer = setTimeout(async () => {
      if (!planId) return;
      try { await shabbatPlanService.upsertDishAssignment(planId, round, sink, person); }
      catch { toast.error('שגיאה בשמירת חלוקת כלים'); }
    }, 800);
    setDishTimers(prev => ({ ...prev, [key]: timer }));
  };

  const handleApplyDefaults = async () => {
    if (!planId) return;
    try {
      await shabbatPlanService.applyDefaultsToPlan(planId);
      await loadData(currentFriday);
      toast.success('ברירות המחדל נטענו');
    } catch {
      toast.error('שגיאה בטעינת ברירות המחדל');
    }
  };

  const formatFridayDate = () => {
    const d = new Date(currentFriday + 'T00:00:00');
    const sat = new Date(d);
    sat.setDate(sat.getDate() + 1);
    const fmt = (dt: Date) => `${dt.getDate()}/${dt.getMonth() + 1}`;
    return `שבת ${fmt(d)} - ${fmt(sat)}`;
  };

  // Build preview recipes for SlotPreviewDialog
  const getPreviewRecipes = (slot: 'friday' | 'saturday' | 'seudah_shlishit') => {
    const slotSections = sections.filter(s => s.slot === slot);
    const recipeIds = slotSections.flatMap(s => s.recipes.map(r => r.recipe_id).filter(Boolean));
    return allRecipes.filter(r => recipeIds.includes(r.id));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-pulse text-muted-foreground">טוען...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">תכנון שבת</h1>
        <p className="text-muted-foreground">תכנן את ארוחות השבת, הכנות נוספות וחלוקת כלים</p>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="outline" size="icon" onClick={() => navigateWeek(-1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-muted-foreground" />
            <span className="font-medium text-lg">{formatFridayDate()}</span>
          </div>
          <Button variant="outline" size="icon" onClick={() => navigateWeek(1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setCurrentFriday(shabbatPlanService.getWeekFriday())}>
            השבת הקרובה
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={handleApplyDefaults}>
          טען ברירות מחדל
        </Button>
      </div>


      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-6 order-2 lg:order-1">
          <ShabbatExtraRecipes
            extraRecipes={extraRecipes}
            allRecipes={allRecipes}
            onAdd={handleAddExtraRecipe}
            onRemove={requestRemoveExtraRecipe}
            onUpdate={handleUpdateExtraRecipe}
          />

          <DishWashingTable assignments={dishAssignments} onChange={handleDishChange} />
        </div>

        <div className="space-y-6 order-1 lg:order-2">
          <ShabbatMealCard
            title="ערב שבת"
            sections={fridaySections}
            allRecipes={allRecipes}
            products={products}
            onAddSection={(name, order) => handleAddSection('friday', name, order)}
            onDeleteSection={requestDeleteSection}
            onAddRecipe={handleAddRecipe}
            onRemoveRecipe={requestRemoveRecipe}
            onUpdateRecipe={handleUpdateRecipe}
            onRecipeAssignmentChange={handleRecipeAssignmentChange}
            onReorderSections={handleReorderSections}
            onReorderRecipes={handleReorderRecipes}
            onPreview={() => setPreviewSlot('friday')}
          />
          <ShabbatMealCard
            title="שבת בוקר"
            sections={saturdaySections}
            allRecipes={allRecipes}
            products={products}
            onAddSection={(name, order) => handleAddSection('saturday', name, order)}
            onDeleteSection={requestDeleteSection}
            onAddRecipe={handleAddRecipe}
            onRemoveRecipe={requestRemoveRecipe}
            onUpdateRecipe={handleUpdateRecipe}
            onRecipeAssignmentChange={handleRecipeAssignmentChange}
            onReorderSections={handleReorderSections}
            onReorderRecipes={handleReorderRecipes}
            onPreview={() => setPreviewSlot('saturday')}
          />
          <ShabbatMealCard
            title="סעודה שלישית"
            flat
            sections={seudahShlishitSections}
            allRecipes={allRecipes}
            products={products}
            onAddSection={(name, order) => handleAddSection('seudah_shlishit', name, order)}
            onDeleteSection={requestDeleteSection}
            onAddRecipe={handleAddRecipe}
            onRemoveRecipe={requestRemoveRecipe}
            onUpdateRecipe={handleUpdateRecipe}
            onRecipeAssignmentChange={handleRecipeAssignmentChange}
            onReorderSections={handleReorderSections}
            onReorderRecipes={handleReorderRecipes}
            onPreview={() => setPreviewSlot('seudah_shlishit')}
          />

        </div>
      </div>

      {previewSlot && (
        <SlotPreviewDialog
          open={!!previewSlot}
          onOpenChange={(open) => { if (!open) setPreviewSlot(null); }}
          title={previewSlot === 'friday' ? 'ערב שבת' : previewSlot === 'saturday' ? 'שבת בוקר' : 'סעודה שלישית'}
          recipes={getPreviewRecipes(previewSlot)}
          products={products}
        />
      )}

      <ConfirmDeleteDialog
        open={isOpenDeleteSection}
        onOpenChange={cancelDeleteSection}
        onConfirm={confirmDeleteSection}
        title="מחיקת חלק"
        description="האם למחוק את החלק ואת כל המתכונים בו?"
      />

      <ConfirmDeleteDialog
        open={isOpenRemoveRecipe}
        onOpenChange={cancelRemoveRecipe}
        onConfirm={confirmRemoveRecipe}
        title="הסרת מתכון מהחלק"
        description="האם להסיר את המתכון מהחלק? המתכון עצמו לא יימחק."
      />

      <ConfirmDeleteDialog
        open={isOpenRemoveExtraRecipe}
        onOpenChange={cancelRemoveExtraRecipe}
        onConfirm={confirmRemoveExtraRecipe}
        title="הסרת הכנה נוספת"
        description="האם להסיר את ההכנה הנוספת?"
      />
    </div>
  );
};

export default ShabbatPlan;

