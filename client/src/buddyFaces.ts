// "Trợ lý vui vẻ" personalities (spec 016): the face of each one, a 256 px WebP with a transparent background.
import type { PersonaId } from "@shared/buddy-lines";
import chillba from "./assets/buddy/chillba.webp";
import honho from "./assets/buddy/honho.webp";
import meday from "./assets/buddy/meday.webp";
import sassy from "./assets/buddy/sassy.webp";

export const PERSONA_FACES: Record<PersonaId, string> = { honho, chillba, sassy, meday };
