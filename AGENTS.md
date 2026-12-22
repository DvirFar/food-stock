## Modal scrolling
- Keep scroll-aware heading state in the shared dialog primitives so nested scroll areas and scrolling dialogs use the same compact title behavior; mark only noninteractive heading details with `data-dialog-header-detail` so controls remain accessible.
- Use a bounded flex column with a `min-h-0` scrolling body for recipe viewing so collapsing the heading returns its space to the recipe content.

## Shabbat recipe assignments
- Keep unsaved assignee drafts in the planner, keyed by the shared dish identity, and project them onto every meal; commit on blur/Enter so typing synchronizes instantly without a request per keystroke.

## Cloud schema changes
- Apply new schema changes through the Lovable migration tool and keep its generated Drizzle history unchanged so deployed schema and migration tracking stay aligned.