import { LIT } from "@tripot/shared/theheist";

/*
 * Quelqu'un collé à la caméra d'épaule boucherait la vue : il devient une silhouette translucide (people.ts). Elle ne suit pas la lumière du lieu ; elle
 * ne remplace donc qu'un corps que l'on voit déjà bien. Dans l'ombre, ou à peine apparu, il se dessine comme partout ailleurs : sombre, ou pas du tout.
 */
/** De l'œil à son axe (m) : il devient translucide, et redevient entier un peu plus loin. */
export const STUCK = 1.05;
export const CLEAR = 1.25;

/** `was` : il l'était déjà ; `lit` : lumière sur lui, comme la comptent les règles ; `vis` : apparu, de 0 à 1. */
export const sheer = (gap: number, was: boolean, lit: number, vis: number): boolean => gap < (was ? CLEAR : STUCK) && lit >= LIT && vis >= 0.99;
