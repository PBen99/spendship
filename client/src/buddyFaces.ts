// "Trợ lý vui vẻ" personalities (spec 016): the face of each one, drawn for Spendship in a flat 2D style.
import type { PersonaId } from "@shared/buddy-lines";
import chillba from "./assets/buddy/chillba.svg";
import honho from "./assets/buddy/honho.svg";
import meday from "./assets/buddy/meday.svg";
import sassy from "./assets/buddy/sassy.svg";

export const PERSONA_FACES: Record<PersonaId, string> = { honho, chillba, sassy, meday };
