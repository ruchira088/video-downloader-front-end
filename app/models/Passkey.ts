import { z } from "zod/v4"
import { ZodDateTime, ZodOptional } from "~/types/Zod"

export const Passkey = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: ZodDateTime,
  lastUsedAt: ZodOptional(ZodDateTime),
})

export type Passkey = z.infer<typeof Passkey>

/** What the browser needs to create or use a passkey. The server accepts one response to it, within 10 minutes. */
export type Ceremony<Options> = {
  readonly ceremonyId: string
  readonly options: Options
}

// The options go straight to the browser, which validates them itself
export const Ceremony = <Options>() =>
  z.object({
    ceremonyId: z.string(),
    options: z.custom<Options>((value) => typeof value === "object" && value !== null),
  })
