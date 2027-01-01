---
title: "Estimate a repair and track core credits"
description: "Set parts prices, send an estimate for a customer signature, and track the vendor credit for a returned part."
lastReviewed: 2026-12-28
personas: ["owner","admin"]
requirement: "You need the Owner or Admin role and an internet connection."
---

# Estimate a repair and track core credits

In **Work Orders**, you can set parts prices and see which cores still need a return or a credit. Each ticket holds its own customer estimates and core charges.

<GuidePlayer guide="how-estimate-a-repair" />

## Set parts prices

In **Work Orders**, select **Parts pricing**, then **Add tier**. Enter the markup percentage for costs starting at $0. Add another tier for each higher starting cost.

For example, suppose you want 25% below $100 and 10% from $100 up. Enter $0 and 25%, then $100 and 10%. Enter $100 in **Test cost**. The preview shows $110.

Select **Save pricing**. To return to inventory cost, remove the tiers from the bottom up and select **Disable markup**.

When someone adds a part from inventory, EquipQR applies the percentage to the unit cost and rounds to the nearest cent. Existing charges keep their prices. Labor and custom lines use the prices you enter. Offline, check the displayed charge. If the device has no saved tiers, it uses inventory cost.

## Get customer approval

### Prepare the estimate

Open an active ticket. Under **Itemized Costs**, select **New estimate**. Describe the unit and scope of work. Add parts and labor. To copy the ticket's existing lines into the estimate, select **Replace with saved charges**. Quoting a part does not deduct stock.

Check each description for internal notes and verify the prices. Confirm your review, then select **Create approval link**.

### Send the link

Copy the link before closing the dialog. **Email** and **Text** open a draft on your device. Choose the recipient and send it yourself. Only share the link with the person who can authorize the work. Anyone with it can respond once within seven days.

Ask the customer to choose **Approve** or **Decline**, type their full name, confirm the decision, and sign. They can print or save a PDF before leaving the page.

### Check the response

On the ticket, expand the estimate. Check the decision, name, time, and exact items. The approved revision stays on the ticket. Record actual parts and labor separately.

To replace a pending link, expand the estimate and choose **Withdraw estimate**. Confirm withdrawal. To issue a new link, select **Revise estimate**. Completing or cancelling the ticket closes any pending link. A change to the work order does not change the customer's signed scope.

## Compare approval with the final bill

Check **Itemized Costs** before closing the work order. The comparison shows the latest signed revision, its subtotal before tax, and any added, removed, or changed charges. A different part at the same price still needs review. A declined revision leaves the previous signed estimate in place.

Correct any entry errors. For additional work, use **Revise estimate** while the ticket is open. To copy current charges, choose **Replace with saved charges**. Check the charges before sharing the link.

In **Finished Paperwork**, match the completed visit and save the paper to compare its lines. You can select **Set aside for price or approval** while the shop checks the discrepancy. The desk checks any separate paper approval and tax-inclusive limit independently.

If the customer authorized the bill separately, a shop administrator can choose **Record approval evidence** on the work order. On linked paper, the shop owner can also record evidence. Record who approved it, when, and where to find the evidence. Resolve any remaining holds before invoicing.

For a signed change order, open [Private documents](../administration/track-private-documents) from the work order. Verify the original and link the version that covers the work. A link leaves the approval check and any holds in place.

The review covers only the charges and payer you checked. The estimate keeps the original signature. Both invoice paths check approval again before export. Visits without estimates can follow the usual billing process.

## Follow a core through to credit

Under **Itemized Costs**, select **Track core**. Enter the part, vendor, amount, and deadline, then select **Save core**. The core starts at **On machine**.

Select **Mark pulled** when you remove it. Choose **Mark returned** after sending it back to the vendor.

In **Work Orders**, expand **Core returns**. Check the outstanding total. To find missed deadlines, including on completed tickets, select **Overdue only**.

When the vendor applies the credit, select **Record credit**. The core leaves the open list and stays on the ticket. To correct a status, select **Back** on the ticket. Tracking a vendor credit does not add a customer charge.
