import type { Split } from "./money";
import { payout, type Posting } from "./postings";

/**
 * The pilot payout rail (spec D.1 pilot_payment_mode = manual_verified, overnight CP-5): MUSHIN never moves money
 * through an API. A staff member sends the bank / Raast transfer by hand, then records its reference; this turns that
 * confirmation into the payout posting. It refuses a missing staff member or reference. The database then refuses the
 * payout unless the creator's claim and payout method are verified and the method's cooldown has passed.
 */
export type ManualTransferConfirmation = { orderId: string; split: Split; transferReference: string; confirmedByStaffId: string };

export class ManualVerifiedRailAdapter {
  readonly mode = "manual_verified" as const;

  confirmTransfer(c: ManualTransferConfirmation): { posting: Posting; confirmedByStaffId: string } {
    if (!/^[0-9a-f-]{36}$/i.test(c.confirmedByStaffId)) throw new RangeError("a manual transfer is confirmed by a named staff member");
    if (c.split.netMinor <= 0n) throw new RangeError("nothing to pay");
    return { posting: payout(c.orderId, c.split, c.transferReference), confirmedByStaffId: c.confirmedByStaffId };
  }
}
