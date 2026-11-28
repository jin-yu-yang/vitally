// What each exit from Add a case or a case page does once it may go (change
// ask-before-leaving-a-case-page, design D4). app.mjs builds the table once:
// each exit's handler runs it after the leave guard, and the confirm in
// either leave dialog runs it directly, past the guard. Every exit drops the
// form drafts first (design D6a).
//
// closeOpenDialog closes an open drawer the way app.mjs does, keyboard
// bookkeeping included; it is the only piece of the page the table needs.
export function createExits({ formDrafts, controller, closeOpenDialog }) {
  return Object.freeze({
    "open-board": () => {
      formDrafts.clear();
      controller.navigate("staff");
    },
    "open-cases": () => {
      formDrafts.clear();
      controller.navigate("office-cases");
    },
    // navigate() reads nothing; the Roster's list is read on arrival.
    "open-volunteers": () => {
      formDrafts.clear();
      controller.navigate("office-volunteers");
      void controller.loadVolunteers();
    },
    // Likewise Post an update's table (change add-posted-updates).
    "open-post-update": () => {
      formDrafts.clear();
      controller.navigate("office-updates");
      void controller.loadPostedUpdates();
    },
    // My profile (change add-my-profile): read when it opens.
    "open-my-profile": () => {
      formDrafts.clear();
      void controller.navigate("my-profile");
    },
    // And Season settings (change add-season-settings).
    "open-season-settings": () => {
      formDrafts.clear();
      controller.navigate("office-settings");
      void controller.loadSeasonSettings();
    },
    // And the Schedule, on today (change add-volunteer-schedule).
    "open-schedule": () => {
      formDrafts.clear();
      void controller.openSchedule();
    },
    // The Office / Cases switch (change add-workspace-switch).
    "set-workspace-side": async (side) => {
      formDrafts.clear();
      await controller.setWorkspaceSide(side);
    },
    // Pressed again while on the page: a fresh draft, which is what it asks for.
    "open-add-case": async () => {
      formDrafts.clear();
      await controller.openAddCase();
    },
    // Another case is another set of forms; nothing half-typed follows it.
    "open-case": async (_side, caseId) => {
      formDrafts.clear();
      // From inside a drawer: the drawer must not stay open over the case.
      if (controller.getState().dialog) closeOpenDialog();
      await controller.selectCase(caseId);
    },
    // "Continue in Add a case" on an office draft's Overview: that draft, fresh.
    "continue-add-case": async (_side, caseId) => {
      formDrafts.clear();
      await controller.openAddCase({ caseId });
    },
  });
}
