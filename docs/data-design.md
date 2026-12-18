# Uniforms Inventory App: Data Design (Step 1)

Draft for review, 22 Nov 2026. Based on "Uniform stock list.xlsx", used as reference only. No historical rows will be imported.

## 1. Approach

The old Excel keeps one column per item and size (about 270 columns). The app instead stores one row per item and size moved. Stock is calculated, never typed in.

All data lives in one SharePoint site ("Uniforms Inventory"), as the lists below. The app reads and writes them through Microsoft Graph, using each admin's Microsoft 365 login.

## 2. SharePoint lists

### Master data

**Items** (one row per item and size, called a SKU)
| Column | Type | Example |
|---|---|---|
| Category | Choice | Shirts, Pants, T-Shirts, Coats, Chudithar, Safety Shoes, Accessories |
| ItemName | Text | Shirt (Full) |
| Colour | Text | Blue |
| Size | Text | 40 |
| UnitPrice | Number (INR) | 350 |
| ReorderLevel | Number | 30 (set per item, see section 3) |
| ReorderQty | Number | 40 |
| Active | Yes/No | Yes |

**Sites**: SiteName, Client, City, SiteManager, Active
**Vendors**: VendorName, Contact, Phone, Email, GST, Active
**Employees**: EmployeeID, Name, Site (lookup), Designation, Gender, Phone, JoinDate, Active

### Transactions

**Movements** (header, one row per delivery, return, purchase or adjustment)
| Column | Type | Notes |
|---|---|---|
| MovementNo | Text | Auto, e.g. DEL-2026-0001 |
| Type | Choice | Purchase, Delivery, Return, Adjustment |
| Date | Date | |
| Site | Lookup to Sites | Delivery and Return |
| Vendor | Lookup to Vendors | Purchase |
| RequesterName | Text | |
| SiteManager | Text | Filled from Site |
| RequestSource | Choice | Mail, WhatsApp, Direct, Portal |
| DeliveryMode | Choice | Courier, Porter, By Hand, Portal |
| CourierID | Text | |
| PorterCost | Number | |
| InvoiceNo | Text | Purchase |
| Status | Choice | Requested, Dispatched, Delivered, Cancelled |
| DeliveredOn | Date | |
| TotalQty, TotalAmount | Number | Calculated by the app |
| Remarks | Text | |
| Attachment | File | Request mail, invoice, courier slip |

**MovementLines** (one row per SKU in a movement)
| Column | Type |
|---|---|
| Movement | Lookup to Movements |
| Item | Lookup to Items |
| Employee | Lookup to Employees (optional) |
| Qty | Number |
| UnitPrice | Number (copied from Item at the time) |
| LineAmount | Number |

**Employee tracking:** deliveries and returns still go to a site, but each line can name the employee who received it. This gives an employee-wise history (what was issued, when, last issue date) without changing the site totals.

**Stock rule:** stock per SKU = Purchases + Returns + Adjustments (positive or negative) minus Deliveries. Your physical count will be entered as one opening Adjustment.

## 3. Item catalog and reorder levels

Full list of 118 SKUs with prices and reorder levels: [items-master.xlsx](/mnt/project-files/uniforms-app/items-master.xlsx). Summary:

| Item | Sizes | Price (INR) |
|---|---|---|
| Shirt (Full Sleeve) | 32 to 46 | 350 |
| Shirt (Half Sleeve) | 32 to 42 / 44, 46 | 315 / 330 |
| Pant (Blue), Pant (Black) | 28 to 46 | 320 |
| T-Shirt (Blue) | S to 5XL | 295 |
| T-Shirt (Maroon), T-Shirt (Green) | S to 4XL | 295 |
| Coat (Maroon) | S to 3XL | 500 |
| Coat (Grey with Pink), separate item | S to 3XL | 500 |
| Coat (Green) | 34 to 46 | 340 |
| Chudithar | S to 5XL | 975 |
| Safety Shoe (Double Density) | 5 to 12 | 710 |
| Safety Shoe (Normal) | 5 to 12 | 510 |
| Ladies Safety Shoe (Normal) | 4 to 9 | 650 |
| Ladies Shoe (Canvas) | 4 to 9 | 125 |
| Helmet / Goggles / ID Card Pouch + Head Cap | Free size | 155 / 40 / 120 |
| Gloves, Earplug | Free size | Not in Excel |

**Reorder levels** are set per SKU from past issues (Apr 2025 to Mar 2026 deliveries):
- Reorder Level = 1.5 months of average issue, rounded up to 5 (minimum 5)
- Reorder Qty = 2 months of average issue, rounded up to 10 (minimum 10)
- Example: Pant Blue 34 issues about 106 a month, so reorder at 160 and order 220.
- The app will recalculate these every month from live data, and admins can override any item.

Spellings cleaned (Block to Black, Meroon to Maroon, Cannvas to Canvas).

Also found: 51 sites, 7 site managers, 6 vendors (Apex Clothing, Bright Enterprises, RM Fabrics, Sarvam Safety Equipments, Safe Secure Safety Equipment, Capding ID Card). These will be loaded as starting master data.

## 4. App screens

1. Dashboard: stock value, low stock items, this month's deliveries and returns
2. Stock: by item and size, filter by category, export to Excel
3. New Delivery: pick site, add items in a size grid like the Excel, attach request
4. New Return: same layout, from a site
5. New Purchase: pick vendor, add items, invoice details
6. Movements history: search and filter, edit status
7. Masters: Items, Sites, Vendors, Employees
8. Employee history: items issued to an employee, by date
9. Reports: site-wise and month-wise consumption (like the current Sheet1 / pivot), vendor-wise purchases

Users: Admins only, controlled by a Microsoft 365 group. Brand colours: Burnt Sienna #CB4B2F, Zinc 900 #18181B, background #FAFAFA.

Alerts: email to admins when a SKU falls below its reorder level.

## 5. Decisions (22 Nov 2026)

1. Prices taken from the Excel.
2. Issue to sites, with optional employee per line for employee-wise tracking.
3. Coat (Grey with Pink) is a separate item.
4. Reorder levels set per item from issue history.

Still open: prices for Gloves and Earplug (they appear in the Excel without a price). Opening stock count to come from you later.
