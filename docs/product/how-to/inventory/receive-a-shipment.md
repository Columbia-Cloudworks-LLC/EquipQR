---
title: "Receive and label a shipment"
description: "Count lots by container, verify their locations, and separate shop stock from parts for sale."
lastReviewed: 2026-12-31
personas: ["admin","owner","manager"]
requirement: "Owners, admins, and Parts Managers can start receipts. Assigned members can count. Owners and admins approve sales."
---

# Receive and label a shipment

Use one receipt for a shipment and a separate lot for each container, condition, or serial number. If two boxes contain the same part, link both lots to one catalog item. The boxes keep their original tags.

<GuidePlayer guide="how-receive-a-shipment" />

## Set up the receipt

**1.** Open **Inventory**, then **Receiving**. Select **New receipt** if you already have receipts.

**2.** Enter a receipt name and comma-separated container codes. Select **Create receipt**.

**3.** Under **Setup**, register each staging and storage bin. Use a code such as `WH1-A02-R3-S1`.

**4.** Count the shipment yourself or assign counters and share the crew link with those members. A counting assignment applies to this receipt alone.

**5.** For a packing list, open **Manifest**. Paste rows with column headings or open a CSV file. Map the container to **source** and supply a unique **tag** and registered **bin** for each row.

**6.** Enter expected quantities in stock units. Leave the counted quantity blank for a blind count. Check potential matches before linking a part. Import the ready rows. An exact repeat skips the saved lot. For a changed tag, compare the old and new values. Keep the saved lot or apply the correction with a reason. Reverse an approved lot before changing its count.

## Count at the container

**1.** While online, open the receipt on each device and select **Start counting** under **Count**.

**2.** For an existing manifest line, open **Lots** and select **Identify / recount**. For an unexpected part, use the new tag on **Count**.

**3.** Scan or type a barcode. Keep unknown parts under their provisional tags. Photograph markings and defects and record the bin, condition, and quantity.

**4.** For two cartons of 12, enter 2 packs and 12 units per pack. The receipt records 24 pieces. Measured goods use whole base units. For example, 1.5 feet becomes 18 inches.

**5.** Select **Save & next**. With a weak connection, keep using the same device and account. Reconnect and select **Sync counts**. Check any conflicting lot against the physical count before retrying.

**6.** Save or discard remaining drafts, then select **Finish counting** on each device.

## Verify labels and put parts away

**1.** Under **Labels**, select the lots. Choose letter sheets or thermal labels and print the PDF at actual size. To mark the bins, select **Download bin labels**.

**2.** Choose **Per pack** for whole cartons. Check the sequence and quantity on each sticker. Print any excluded measured lengths or split packs separately with lot labels. Attach each sticker, select **Applied**, scan its QR code and bin, then select **Verify**. A reprint replaces all earlier stickers for the lot.

**3.** Under **Decisions**, choose a lot, check the inspection and fit evidence, then enter separate quantities for general use, planned work, spares, sale, and scrap. Any remainder stays on hold. Confirm fit or general shop use. Choose an open work order for planned repairs. For a sale, record a photo, dimensions and weight under **Count**. Enter each selling expense, using zero only for a confirmed zero cost. Compare the net offers.

**4.** Select **Save proposal** for review. Reviewers must check count differences and any stock movements. Only an owner or admin can approve an allocation that includes a sale.

**5.** Select **Approve allocation**. Only shop quantities enter inventory. Under **Lots**, select **Move** to transfer all or part of a shop balance to another registered bin.

**6.** Print and verify replacement stickers after a release or transfer. Separate shop, sale, hold and scrap quantities. Search **Parts** by destination bin to check the new balance.

**7.** Use **Issue to linked work order** for planned repairs. Planned units and critical spares stay out of available stock. To return all remaining reserved units to general use, record the reason and select **Release reservations**.

## Reinspect held units after a partial release

Open **Decisions** on the original lot. Reopen its container first if needed. Enter a new tag and reason, then select **Separate held units**. The original lot retains its shop, sale and scrap allocations, including anything already issued. The owner CSV links the tags and preserves the count before separation.

Find the new tag in **Lots**. Recount the held units and record the new inspection result. Print and verify the new label and replace the original label on any remaining stock. Approve the new lot separately. If the entire lot is on hold, reverse the original decision for reinspection.

## Close the containers and hand off sales

**1.** Under **Report**, check counted quantities by unit, unapproved lots, and missing prices. Select **Download summary** for the owner or **Download owner CSV** for the individual decisions. Both exports stay preliminary until all devices finish, staff verify every sticker and approve each lot, and all containers close. Reconnect and download the final copy after sign-off.

**2.** Under **Setup**, close each container once all devices have finished and every lot has approval and a verified tag.

**3.** For approved sales, choose the product photos under **Decisions** and download the seller ZIP. Complete the photo selection, measurements, inspection and label checks before handing off the packet. Share only its public folder. Keep the picking slip and price floor internal.

**4.** Publish the listing separately. Record its reference and update the sale through picking and shipment. Record actual net proceeds when sold. Canceled and returned allocations go back on hold.

If a decision needs correction, reopen the container and enter a reversal reason. You can reverse an allocation only while all released shop units remain and no active listing or shipment blocks the reversal.
