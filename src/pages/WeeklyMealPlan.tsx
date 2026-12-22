import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { ChevronRight, ChevronLeft, CalendarDays, StickyNote, Plus, UtensilsCrossed, X, Eye, Trash2, Check, ChevronsUpDown } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { weeklyPlanService, WeeklySlotRecipe, WeeklyPlanDayNote } from '@/services/weeklyPlanService';
import { recipeService } from '@/services/recipeService';
import { productService } from '@/services/productService';
import { Recipe, Product } from '@/types';
import { SlotPreviewDialog } from '@/components/SlotPreviewDialog';
import { ConfirmDeleteDialog } from '@/components/ConfirmDeleteDialog';
import { useConfirmDelete } from '@/hooks/useConfirmDelete';
import { toast } from 'sonner';
import { createDebouncedNotes } from '@/lib/debouncedNotes';


const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];
const MEAL_TYPES = [
  { key: 'lunch' as const, label: 'צהריים' },
  { key: 'dinner' as const, label: 'ערב' },
];

const WeeklyMealPlan = () => {
  const [currentWeekStart, setCurrentWeekStart] = useState(() => weeklyPlanService.getWeekStart());
  const [planId, setPlanId] = useState<string | null>(null);
  const [slotRecipes, setSlotRecipes] = useState<WeeklySlotRecipe[]>([]);
  const [notes, setNotes] = useState<WeeklyPlanDayNote[]>([]);
  const [allRecipes, setAllRecipes] = useState<Recipe[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  const noteSaver = useRef<ReturnType<typeof createDebouncedNotes>>();
  if (!noteSaver.current) noteSaver.current = createDebouncedNotes(() => toast.error('שגיאה בשמירת הערה'));

  // Adding recipe state
  const [addingFor, setAddingFor] = useState<{ day: number; mealType: 'lunch' | 'dinner' } | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [recipePickerOpen, setRecipePickerOpen] = useState(false);
  const [recipeSearch, setRecipeSearch] = useState('');

  // Preview state
  const [previewSlot, setPreviewSlot] = useState<{ day: number; mealType: 'lunch' | 'dinner'; title: string } | null>(null);

  const loadedWeekRef = useRef<string | null>(null);
  const loadWeek = useCallback(async (weekStart: string) => {
    // Only show the full-page spinner when switching weeks; refreshes after edits are silent
    if (loadedWeekRef.current !== weekStart) setLoading(true);
    try {
      const [plan, recipesData, productsData] = await Promise.all([
        weeklyPlanService.getOrCreatePlan(weekStart),
        recipeService.getAll(),
        productService.getAll(),
      ]);
      setPlanId(plan.id);
      setAllRecipes(recipesData);
      setProducts(productsData);

      const [slotRecipesData, notesData] = await Promise.all([
        weeklyPlanService.getSlotRecipes(plan.id),
        weeklyPlanService.getNotes(plan.id),
      ]);
      setSlotRecipes(slotRecipesData);
      setNotes(notesData);
      setPendingNotes({});
      loadedWeekRef.current = weekStart;
    } catch (e) {
      console.error('Failed to load weekly plan:', e);
      toast.error('שגיאה בטעינת תכנון שבועי');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadWeek(currentWeekStart); }, [currentWeekStart, loadWeek]);
  useEffect(() => () => noteSaver.current.flush(), [currentWeekStart]);

  const navigateWeek = (direction: number) => {
    const d = new Date(currentWeekStart + 'T00:00:00');
    d.setDate(d.getDate() + direction * 7);
    setCurrentWeekStart(weeklyPlanService.getWeekStart(d));
  };

  const getSlotRecipesList = (day: number, mealType: 'lunch' | 'dinner') =>
    slotRecipes.filter(sr => sr.day_of_week === day && sr.meal_type === mealType);

  const getSlotRecipesResolved = (day: number, mealType: 'lunch' | 'dinner'): Recipe[] => {
    const entries = getSlotRecipesList(day, mealType);
    return entries
      .map(sr => allRecipes.find(r => r.id === sr.recipe_id))
      .filter(Boolean) as Recipe[];
  };

  const getNoteContent = (day: number, noteType: 'lunch' | 'dinner' | 'general') => {
    const key = `${day}-${noteType}`;
    if (key in pendingNotes) return pendingNotes[key];
    return notes.find(n => n.day_of_week === day && n.note_type === noteType)?.content || '';
  };

  const handleNoteChange = (day: number, noteType: 'lunch' | 'dinner' | 'general', value: string) => {
    if (!planId) return;
    const key = `${day}-${noteType}`;
    setPendingNotes(prev => ({ ...prev, [key]: value }));
    noteSaver.current.schedule(`${planId}:${key}`, () => weeklyPlanService.upsertNote(planId, day, noteType, value));
  };

  const handleAddRecipe = async (day: number, mealType: 'lunch' | 'dinner') => {
    if (!selectedRecipeId || !planId) return;
    const id = crypto.randomUUID();
    const recipeId = selectedRecipeId;
    const currentCount = getSlotRecipesList(day, mealType).length;
    setSlotRecipes(prev => [...prev, { id, plan_id: planId, day_of_week: day, meal_type: mealType, recipe_id: recipeId, sort_order: currentCount, created_at: new Date().toISOString() }]);
    setSelectedRecipeId('');
    setRecipePickerOpen(false);
    setRecipeSearch('');
    setAddingFor(null);
    try {
      await weeklyPlanService.addSlotRecipe(planId, day, mealType, recipeId, currentCount, id);
    } catch {
      toast.error('שגיאה בהוספת מתכון');
      setSlotRecipes(prev => prev.filter(sr => sr.id !== id));
    }
  };

  const handleRemoveRecipe = async (id: string) => {
    if (!planId) return;
    const snapshot = slotRecipes;
    setSlotRecipes(prev => prev.filter(sr => sr.id !== id));
    try {
      await weeklyPlanService.removeSlotRecipe(id);
    } catch {
      toast.error('שגיאה בהסרת מתכון');
      setSlotRecipes(snapshot);
    }
  };

  const { requestConfirm, confirm, cancel, isOpen } = useConfirmDelete<string>(handleRemoveRecipe);


  const handleClearSlot = async (day: number, mealType: 'lunch' | 'dinner') => {
    if (!planId) return;
    const snapshot = slotRecipes;
    setSlotRecipes(prev => prev.filter(sr => !(sr.day_of_week === day && sr.meal_type === mealType)));
    try {
      await weeklyPlanService.clearSlotRecipes(planId, day, mealType);
    } catch {
      toast.error('שגיאה בניקוי ארוחה');
      setSlotRecipes(snapshot);
    }
  };

  const formatWeekRange = () => {
    const start = new Date(currentWeekStart + 'T00:00:00');
    const end = new Date(start);
    end.setDate(end.getDate() + 4);
    const fmt = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
    return `${fmt(start)} - ${fmt(end)}`;
  };

  const getDayDate = (dayIndex: number) => {
    const d = new Date(currentWeekStart + 'T00:00:00');
    d.setDate(d.getDate() + dayIndex);
    return `${d.getDate()}/${d.getMonth() + 1}`;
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
        <h1 className="text-3xl font-bold tracking-tight">תכנון שבועי</h1>
        <p className="text-muted-foreground">תכנן את הארוחות שלך לימים ראשון עד חמישי</p>
      </div>

      {/* Week navigation */}
      <div className="flex items-center justify-center gap-4">
        <Button variant="outline" size="icon" onClick={() => navigateWeek(-1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-muted-foreground" />
          <span className="font-medium text-lg">{formatWeekRange()}</span>
        </div>
        <Button variant="outline" size="icon" onClick={() => navigateWeek(1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCurrentWeekStart(weeklyPlanService.getWeekStart())}>
          היום
        </Button>
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        {DAYS_HE.map((dayName, dayIndex) => (
          <Card key={dayIndex} className="min-w-0">
            <CardHeader className="pb-2 px-3 pt-3">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Badge variant="outline" className="font-normal text-xs">
                  {getDayDate(dayIndex)}
                </Badge>
                יום {dayName}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-3 pb-3">
              {/* General note */}
              <div className="space-y-1">
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <StickyNote className="h-3 w-3" />
                  <span>הערות</span>
                </div>
                <Textarea
                  placeholder="הערות ליום..."
                  aria-label={`יום ${dayName} - הערות ליום`}
                  value={getNoteContent(dayIndex, 'general')}
                  onChange={(e) => handleNoteChange(dayIndex, 'general', e.target.value)}
                  onBlur={() => noteSaver.current.flush()}
                  rows={2}
                  className="resize-none text-xs"
                />
              </div>

              {/* Meal slots */}
              {MEAL_TYPES.map(({ key, label }) => {
                const recipes = getSlotRecipesList(dayIndex, key);
                const resolvedRecipes = getSlotRecipesResolved(dayIndex, key);
                const hasRecipes = recipes.length > 0;

                return (
                  <div key={key} className="space-y-1.5 border rounded-lg p-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <UtensilsCrossed className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="font-medium text-xs">{label}</span>
                        {hasRecipes && (
                          <Badge variant="secondary" className="text-[10px] h-4 px-1">
                            {recipes.length}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5">
                        {hasRecipes && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              onClick={() => setPreviewSlot({ day: dayIndex, mealType: key, title: `יום ${dayName} - ${label}` })}
                            >
                              <Eye className="h-3 w-3" />
                            </Button>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive">
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>ניקוי ארוחה</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    האם להסיר את כל המתכונים מארוחת {label} ביום {dayName}?
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>ביטול</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => handleClearSlot(dayIndex, key)}>נקה</AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Note */}
                    <Textarea
                      placeholder={`הערות ל${label}...`}
                      aria-label={`יום ${dayName} - הערות ל${label}`}
                      value={getNoteContent(dayIndex, key)}
                      onChange={(e) => handleNoteChange(dayIndex, key, e.target.value)}
                      onBlur={() => noteSaver.current.flush()}
                      rows={1}
                      className="resize-none text-xs"
                    />

                    {/* Compact recipe list */}
                    {hasRecipes && (
                      <div className="space-y-0.5">
                        {recipes.map(sr => {
                          const recipe = allRecipes.find(r => r.id === sr.recipe_id);
                          return (
                            <div key={sr.id} className="flex items-center justify-between text-xs bg-muted/50 rounded px-1.5 py-1">
                              <span className="truncate">{recipe?.name || 'לא נמצא'}</span>
                              <Button variant="ghost" size="icon" className="h-5 w-5 shrink-0" onClick={() => requestConfirm(sr.id)}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>

                          );
                        })}
                      </div>
                    )}

                    {/* Add recipe */}
                    {addingFor?.day === dayIndex && addingFor?.mealType === key ? (
                      <div className="flex flex-wrap gap-1.5">
                        <Popover open={recipePickerOpen} onOpenChange={(open) => { setRecipePickerOpen(open); if (!open) setRecipeSearch(''); }}>
                          <PopoverTrigger asChild>
                            <Button variant="outline" role="combobox" aria-expanded={recipePickerOpen} aria-label="בחר מתכון" className="w-full min-w-0 h-8 justify-between gap-1 px-2 text-xs">
                              <span className="truncate">{allRecipes.find(r => r.id === selectedRecipeId)?.name || 'בחר מתכון...'}</span>
                              <ChevronsUpDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent dir="rtl" align="start" className="w-72 max-w-[calc(100vw-2rem)] p-0">
                            <Command shouldFilter={false}>
                              <CommandInput aria-label="חפש מתכון לפי שם או תגית" placeholder="חפש לפי שם או תגית..." value={recipeSearch} onValueChange={setRecipeSearch} />
                              <CommandList>
                                <CommandEmpty>לא נמצאו מתכונים</CommandEmpty>
                                {allRecipes.filter(recipe => {
                                  const query = recipeSearch.trim().toLowerCase();
                                  return recipe.name.toLowerCase().includes(query) || recipe.tags.some(tag => tag.toLowerCase().includes(query));
                                }).map(recipe => (
                                  <CommandItem key={recipe.id} value={recipe.id} onSelect={() => { setSelectedRecipeId(recipe.id); setRecipePickerOpen(false); setRecipeSearch(''); }} className="gap-2">
                                    <Check className={`h-3 w-3 shrink-0 ${selectedRecipeId === recipe.id ? 'opacity-100' : 'opacity-0'}`} />
                                    <div className="min-w-0">
                                      <div className="break-words">{recipe.name}</div>
                                      {recipe.tags.length > 0 && <div className="text-xs text-muted-foreground break-words">{recipe.tags.join(', ')}</div>}
                                    </div>
                                  </CommandItem>
                                ))}
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                        <Button size="sm" aria-label="הוסף מתכון נבחר" className="h-7 text-xs px-2" onClick={() => handleAddRecipe(dayIndex, key)} disabled={!selectedRecipeId}>
                          <Plus className="h-3 w-3" />
                        </Button>
                        <Button size="sm" variant="ghost" aria-label="ביטול הוספת מתכון" className="h-7 text-xs px-2" onClick={() => { setAddingFor(null); setSelectedRecipeId(''); setRecipePickerOpen(false); setRecipeSearch(''); }}>
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full h-7 text-xs border-dashed"
                        onClick={() => { setAddingFor({ day: dayIndex, mealType: key }); setSelectedRecipeId(''); setRecipeSearch(''); setRecipePickerOpen(true); }}
                      >
                        <Plus className="h-3 w-3 me-1" />
                        הוסף מתכון
                      </Button>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Preview dialog */}
      {previewSlot && (
        <SlotPreviewDialog
          recipes={getSlotRecipesResolved(previewSlot.day, previewSlot.mealType)}
          products={products}
          title={previewSlot.title}
          open={!!previewSlot}
          onOpenChange={(open) => { if (!open) setPreviewSlot(null); }}
        />
      )}

      <ConfirmDeleteDialog
        open={isOpen}
        onOpenChange={cancel}
        onConfirm={confirm}
        title="הסרת מתכון מהתכנון השבועי"
        description="האם להסיר את המתכון מהארוחה? המתכון עצמו לא יימחק."
      />
    </div>
  );
};

export default WeeklyMealPlan;

