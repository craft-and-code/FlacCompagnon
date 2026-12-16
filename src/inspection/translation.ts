import { createContext, useContext } from "solid-js";
import type { Translator } from "./model";

export const Language = createContext<Translator>((english) => english);
export const useLanguage = () => useContext(Language);
