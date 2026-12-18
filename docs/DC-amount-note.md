# Should the Delivery Challan show the amount?

**Decision in v4.0: yes, by default. The DC prints rates and taxable value, and a second "site copy" without values is
available. A setting switches the default copy, and a permission controls who sees values on screen.**

## Why

Uniforms are issued free of charge to our own staff at client sites. No invoice is raised, so the goods move under a
**delivery challan** (CGST Rules, Rule 55: movement of goods other than by way of supply, including goods sent for
job work, on approval, or for own use). Rule 55 lists what a challan contains:

1. date and number of the challan
2. name, address and GSTIN of the consignor
3. name, address and GSTIN (if registered) of the consignee
4. HSN code and description of the goods
5. quantity
6. **taxable value**
7. tax rate and tax amount, where the movement is a supply
8. place of supply (inter-state movement)
9. signature

So the value is part of a compliant challan. It is also what an **e-way bill** is based on: goods worth more than
Rs 50,000 in one consignment need an e-way bill even when moved on a challan (Rule 138). Without a value on the DC
there is nothing to check that threshold against, and nothing for an auditor to reconcile issues with stock.

The site, however, does not need to see what the uniforms cost. Hence two copies.

## What the app does

| | Transport / audit copy (with value) | Site copy (without value) |
|---|---|---|
| Who gets it | Travels with the goods; stores and audit file | Mailed to the site with the dispatch notice; site supervisors |
| Columns | Item (SKU), HSN / GST %, size, employee, qty, UOM, rate, taxable value, totals, value in words | Item (SKU), HSN, size, employee, qty, UOM, total qty |
| Header | Consignor + GSTIN, consignee + GSTIN (or "Unregistered / own site"), address, place of supply, contract, request, transporter, vehicle no, courier / AWB, e-way bill no | same, without e-way bill |
| Statement | "Not for sale. Issued free of charge to own site personnel. Value declared at cost for transport and accounting only." (editable in Settings) | "Not for sale. Issued free of charge to own site personnel. Site copy: rates and values are not shown." |

- **Settings > Delivery challan**: `Show amount on DC` (default on) picks which copy "DC PDF" opens by default;
  e-way bill threshold (default Rs 50,000; the DC asks for the e-way bill number above it and prints "Required" when it
  is missing); default transporter; company state for the place of supply; the statement text.
- **Permission "See rates, values and amounts" (`amounts.view`)**: without it the server removes every rate, value and
  budget from its answers, Excel exports drop money columns, and PDFs are always the site copy. By default only Admin
  and Help Desk have it; Shift Incharge / Supervisor and HR Recruiter do not.
- **Rates cannot be changed on a DC** by anyone without `items.price`: the server takes the rate from the item master.
- **No tax is charged** on the DC: the GST rate is shown for information (HSN / GST column) because the movement is not
  a supply to a third party. If the business later bills a client for uniforms, that is an invoice, not a DC.

## Before go-live, please check

- Company GSTIN (Settings > Company) and site GSTINs where the client site is a registered person (Sites).
- HSN and GST rate per category (Items > Categories & sizes). Defaults: Shirts 6205, Pants 6203, T-Shirts 6109,
  Coats 6203, Chudithar 6204, Safety Shoes 6403 (all 5 %), Accessories no HSN / 18 %. Confirm with the tax team.
- Whether your auditor wants tax amounts printed (not done: no tax is charged on own-use movements).
