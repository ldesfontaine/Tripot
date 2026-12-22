/** Les matières travaillées, lieu par lieu. Un réglage du menu remet celles d'avant : même lumière, mêmes règles, autre peinture. */
const KEY = "tripot.theheist.matieres";
export const fineMatter = {
  get: (): boolean => localStorage.getItem(KEY) !== "avant",
  set: (on: boolean): void => (on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, "avant")),
};
