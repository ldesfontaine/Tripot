/*
 * Les règles tournent dans Node et dans le navigateur, sans dépendre des types de l'un ni de l'autre. De tout ce
 * qu'ils ont en commun, elles n'utilisent que cette fonction.
 */
declare function structuredClone<T>(value: T): T;
