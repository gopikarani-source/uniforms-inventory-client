# Data load 2026: reconciliation report

Source: `data/source/Uniform stock list (2026-12-03).xlsx`. Import batch **IMP0001** (Import page, can be undone).

## Go-live reset
Cutover **2026-03-31**: archived 0 movements, 0 requests and 4 mails to `golive-archive-2026-03-31-1796315022421.json`.

## Counts
| Measure | Value |
|---|---|
| deliveryRowsRead | 336 |
| dcs | 330 |
| dcPieces | 13385 |
| receiptRowsRead | 47 |
| purchases | 46 |
| receiptPieces | 12464 |
| returns | 1 |
| returnPieces | 26 |
| physicalPieces | 1897 |
| openingSkus | 90 |
| openingPieces | 4814 |
| negativeOpenings | 44 |
| negativePieces | -2022 |
| newItems | 26 |
| newSites | 5 |
| newVendors | 0 |
| sitesMatched | 162 |
| flaggedRows | 186 |
| noStatusRows | 154 |
| notLoadedRows | 6 |
| reorderChanged | 93 |
| skusMatchingPhysical | 131 |
| skusOnPhysicalSheet | 131 |
| movementsAfterCount | 0 |

Opening stock is posted on 31 Mar 2026 as one adjustment: for each SKU, physical stock on 1 Dec 2026 less receipts plus issues from 1 Apr. 131 of 131 SKUs on the physical sheet show exactly the counted stock on 1 Dec.

## Negative openings (44)
Posted as 0 opening plus a "Physical count" adjustment on 1 Dec 2026.

| SKU | Item | Size | Physical | Receipts | Issues | Derived | Adjustment |
|---|---|---|---|---|---|---|---|
| UNI-005 | Shirt (Full Sleeve) | 40 | 12 | 132 | 87 | -33 | -33 |
| UNI-006 | Shirt (Full Sleeve) | 42 | 40 | 144 | 87 | -17 | -17 |
| UNI-007 | Shirt (Full Sleeve) | 44 | 31 | 88 | 31 | -26 | -26 |
| UNI-008 | Shirt (Full Sleeve) | 46 | 0 | 92 | 14 | -78 | -78 |
| UNI-009 | Shirt (Half Sleeve) | 32 | 38 | 70 | 6 | -26 | -26 |
| UNI-014 | Shirt (Half Sleeve) | 42 | 24 | 329 | 278 | -27 | -27 |
| UNI-016 | Shirt (Half Sleeve) | 46 | 32 | 137 | 43 | -62 | -62 |
| UNI-022 | Pant (Blue) | 38 | 15 | 523 | 439 | -69 | -69 |
| UNI-023 | Pant (Blue) | 40 | 9 | 364 | 205 | -150 | -150 |
| UNI-024 | Pant (Blue) | 42 | 14 | 281 | 129 | -138 | -138 |
| UNI-025 | Pant (Blue) | 44 | 42 | 133 | 56 | -35 | -35 |
| UNI-026 | Pant (Blue) | 46 | 21 | 86 | 21 | -44 | -44 |
| UNI-031 | Pant (Black) | 36 | 11 | 204 | 150 | -43 | -43 |
| UNI-032 | Pant (Black) | 38 | 30 | 180 | 80 | -70 | -70 |
| UNI-033 | Pant (Black) | 40 | 12 | 105 | 50 | -43 | -43 |
| UNI-034 | Pant (Black) | 42 | 22 | 64 | 40 | -2 | -2 |
| UNI-035 | Pant (Black) | 44 | 14 | 30 | 14 | -2 | -2 |
| UNI-036 | Pant (Black) | 46 | 7 | 30 | 10 | -13 | -13 |
| UNI-041 | T-Shirt (Blue) | XXL | 16 | 640 | 419 | -205 | -205 |
| UNI-042 | T-Shirt (Blue) | 3XL | 38 | 480 | 152 | -290 | -290 |
| UNI-043 | T-Shirt (Blue) | 4XL | 46 | 246 | 21 | -179 | -179 |
| UNI-044 | T-Shirt (Blue) | 5XL | 11 | 108 | 16 | -81 | -81 |
| UNI-045 | T-Shirt (Maroon) | S | 14 | 25 | 7 | -4 | -4 |
| UNI-049 | T-Shirt (Maroon) | XXL | 9 | 137 | 92 | -36 | -36 |
| UNI-050 | T-Shirt (Maroon) | 3XL | 15 | 90 | 39 | -36 | -36 |
| UNI-051 | T-Shirt (Maroon) | 4XL | 0 | 70 | 15 | -55 | -55 |
| UNI-056 | T-Shirt (Green) | XXL | 0 | 40 | 26 | -14 | -14 |
| UNI-057 | T-Shirt (Green) | 3XL | 8 | 35 | 22 | -5 | -5 |
| UNI-070 | Coat (Grey with Pink) | 3XL | 34 | 60 | 15 | -11 | -11 |
| UNI-072 | Coat (Green) | 36 | 20 | 30 | 0 | -10 | -10 |
| UNI-073 | Coat (Green) | 38 | 20 | 30 | 1 | -9 | -9 |
| UNI-076 | Coat (Green) | 44 | 7 | 10 | 2 | -1 | -1 |
| UNI-084 | Chudithar | 4XL | 23 | 100 | 39 | -38 | -38 |
| UNI-085 | Chudithar | 5XL | 14 | 52 | 4 | -34 | -34 |
| UNI-093 | Safety Shoe (Double Density) | 12 | 6 | 69 | 30 | -33 | -33 |
| UNI-097 | Safety Shoe (Normal) | 8 | 2 | 85 | 79 | -4 | -4 |
| UNI-099 | Safety Shoe (Normal) | 10 | 18 | 78 | 56 | -4 | -4 |
| UNI-100 | Safety Shoe (Normal) | 11 | 9 | 40 | 28 | -3 | -3 |
| UNI-101 | Safety Shoe (Normal) | 12 | 8 | 30 | 9 | -13 | -13 |
| UNI-102 | Ladies Safety Shoe (Normal) | 4 | 6 | 10 | 1 | -3 | -3 |
| UNI-114 | Helmet | Free | 0 | 150 | 101 | -49 | -49 |
| UNI-118 | Earplug | Free | 0 | 10 | 0 | -10 | -10 |
| UNI-138 | T-Shirt (Maroon) | 5XL | 0 | 15 | 0 | -15 | -15 |
| UNI-139 | Ladies Safety Shoe (Normal) | 10 | 3 | 5 | 0 | -2 | -2 |

## New items (26, price to confirm)
| SKU | Item | Size | Price | From | Why |
|---|---|---|---|---|---|
| UNI-126 | Shirt (Security) | 38 | 336 | Shirt Full Sleeve | delivery row 618 |
| UNI-127 | Shirt (Security) | 40 | 336 | Shirt Security other sizes | delivery row 618 |
| UNI-128 | Shirt (Security) | 42 | 336 | Shirt Security other sizes | delivery row 618 |
| UNI-129 | Shirt (Security) | 44 | 336 | Shirt Security other sizes | delivery row 618 |
| UNI-130 | Shirt (Security) | 46 | 336 | Shirt Security other sizes | delivery row 618 |
| UNI-131 | Shirt (Half Sleeve Grey (L&T)) | 38 | 331 | Shirt Half Sleeve | delivery row 642 |
| UNI-132 | Shirt (Half Sleeve Grey (L&T)) | 40 | 331 | Shirt Half Sleeve Grey (L&T) other sizes | delivery row 642 |
| UNI-133 | Shirt (Half Sleeve Grey (L&T)) | 42 | 331 | Shirt Half Sleeve Grey (L&T) other sizes | delivery row 642 |
| UNI-134 | Shirt (Half Sleeve Grey (L&T)) | 44 | 331 | Shirt Half Sleeve Grey (L&T) other sizes | delivery row 642 |
| UNI-135 | Safety Shoe (Double Density ESR (Sona)) | 8 | 896 | Safety Shoe Double Density | delivery row 881 |
| UNI-136 | Safety Shoe (Double Density ESR (Sona)) | 10 | 896 | Safety Shoe Double Density ESR (Sona) other sizes | delivery row 881 |
| UNI-137 | Shirt (Half Sleeve Grey (L&T)) | 36 | 331 | Shirt Half Sleeve Grey (L&T) other sizes | delivery row 885 |
| UNI-138 | T-Shirt (Maroon) | 5XL | 310 | T-Shirt Maroon other sizes | receipt row 35 |
| UNI-139 | Ladies Safety Shoe (Normal) | 10 | 778 | Ladies Safety Shoe Normal other sizes | receipt row 41 |
| UNI-140 | Ladies Shoe (Canvas) | 10 | 200 | Ladies Shoe Canvas other sizes | receipt row 41 |
| UNI-141 | Salwar (Ladies Security) | M | 993 | Chudithar | physical stock "Ladies Security Salwar" |
| UNI-142 | Salwar (Ladies Security) | L | 993 | Salwar Ladies Security other sizes | physical stock "Ladies Security Salwar" |
| UNI-143 | Salwar (Ladies Security) | XL | 993 | Salwar Ladies Security other sizes | physical stock "Ladies Security Salwar" |
| UNI-144 | Salwar (Ladies Security) | 2XL | 993 | Salwar Ladies Security other sizes | physical stock "Ladies Security Salwar" |
| UNI-145 | Safety Shoe (Double Density ESD (Flex)) | 7 | 896 | Safety Shoe Double Density | physical stock "Gents Shoe Double Density ESD For Flex Site" |
| UNI-146 | Safety Shoe (Double Density ESD (Flex)) | 8 | 896 | Safety Shoe Double Density ESD (Flex) other sizes | physical stock "Gents Shoe Double Density ESD For Flex Site" |
| UNI-147 | Safety Shoe (Double Density ESD (Flex)) | 11 | 896 | Safety Shoe Double Density ESD (Flex) other sizes | physical stock "Gents Shoe Double Density ESD For Flex Site" |
| UNI-148 | Shirt (Half Sleeve Grey (L&T)) | 34 | 331 | Shirt Half Sleeve Grey (L&T) other sizes | physical stock "Shirt Half grey (L&T Site)" |
| UNI-149 | Shirt (Security) | 36 | 336 | Shirt Security other sizes | physical stock "Securiy Shirt" |
| UNI-150 | Safety Shoe (Double Density ESR (Sona)) | 7 | 896 | Safety Shoe Double Density ESR (Sona) other sizes | physical stock "Gents ESR Shoe Double Density for Sona Site" |
| UNI-151 | Safety Shoe (Double Density ESR (Sona)) | 9 | 896 | Safety Shoe Double Density ESR (Sona) other sizes | physical stock "Gents ESR Shoe Double Density for Sona Site" |

## New sites (5)
| Sheet text | Id | First seen | Closest existing |
|---|---|---|---|
| RE- Dispatch, JE , JE HK,RE Ware house,Chestial | S0206 | Delivery row 578 | RE-VALLAM (0.39) |
| Doshi | S0207 | Delivery row 587 | Doosan Bobcat India Pvt Ltd (0.33) |
| Peble city | S0208 | Delivery row 596 | Sky City Apartment Owners Association (0.43) |
| Site not given (history load) | S0209 | Delivery row 597 | Gestamp Automotive (0.26) |
| Royal enfield | S0210 | Delivery row 622 | RE-ORGM (0.95) |

## Vendors
| Sheet text | Vendor | How |
|---|---|---|
| RM Fabrics | RM Fabrics | exact |
| Bright Enterprises | Bright Enterprises | exact |
| Apex Clothing | Apex Clothing | exact |
| Servam Safety | Sarvam Safety Equipments | exact |
| R.M.Fabrics | RM Fabrics | exact |
| Unique Appreals | Unique Apparels | exact |

## Receipt amounts vs item master
| Row | PO | Vendor | Pieces | Master value | incl. GST | Sheet | Check |
|---|---|---|---|---|---|---|---|
| 33 | PUR-2604-0001 | RM Fabrics | 161 | 52646 | 55278 |  | No amount in the sheet |
| 34 | PUR-2604-0002 | Bright Enterprises | 72 | 42626 | 44757 |  | No amount in the sheet |
| 35 | PUR-2604-0003 | Apex Clothing | 930 | 302220 | 317331 |  | No amount in the sheet |
| 36 | PUR-2604-0004 | RM Fabrics | 305 | 99340 | 104307 |  | No amount in the sheet |
| 37 | PUR-2604-0005 | Apex Clothing | 300 | 173516 | 182192 |  | No amount in the sheet |
| 39 | PUR-2605-0001 | Sarvam Safety Equipments | 160 | 143360 | 150528 |  | No amount in the sheet |
| 40 | PUR-2605-0002 | RM Fabrics | 205 | 66650 | 69983 |  | No amount in the sheet |
| 41 | PUR-SNO-0029 | Bright Enterprises | 205 | 128200 | 134610 | 123310 | Differs by -4,890 |
| 44 | PUR-2605-0003 | Bright Enterprises | 114 | 70230 | 73742 |  | No amount in the sheet |
| 45 | PUR-2605-0004 | RM Fabrics | 365 | 118142 | 124049 |  | No amount in the sheet |
| 47 | PUR-2606-0001 | RM Fabrics | 58 | 39198 | 41158 |  | No amount in the sheet |
| 48 | PUR-2606-0002 | Apex Clothing | 382 | 149606 | 157086 |  | No amount in the sheet |
| 50 | PUR-2606-0003 | RM Fabrics | 325 | 105200 | 110460 |  | No amount in the sheet |
| 62 | PUR-SNO-0011 | Bright Enterprises | 319 | 185134 | 195032 | 184734 | Differs by -400 |
| 64 | PUR-SNO-0012 | Bright Enterprises | 186 | 158996 | 166946 | 139880 | Differs by -19,116 |
| 70 | PUR-2609-0001 | Apex Clothing | 639 | 263733 | 276920 | 275103 | Differs by 11,370 |
| 71 | PUR-2609-0002 | Bright Enterprises | 122 | 96300 | 101115 | 88200 | Differs by -8,100 |
| 81 | PUR-2610-0005 | Bright Enterprises | 215 | 168780 | 177219 |  | No amount in the sheet |
| 82 | PUR-2610-0006 | Bright Enterprises | 7 | 6272 | 6586 | 5624 | Differs by -648 |
| 84 | PUR-2611-0001 | Apex Clothing | 380 | 123115 | 129271 |  | No amount in the sheet |
| 85 | PUR-2611-0002 | RM Fabrics | 270 | 88830 | 93272 |  | No amount in the sheet |
| 86 | PUR-2611-0003 | Apex Clothing | 260 | 144410 | 151631 |  | No amount in the sheet |
| 87 | PUR-2611-0004 | RM Fabrics | 145 | 47145 | 49502 |  | No amount in the sheet |

## Flagged rows (186)
| Sheet | Row | Loaded | Issue |
|---|---|---|---|
| Delivery | 573 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 574 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 575 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 576 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 577 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 578 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 579 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 580 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 581 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 582 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 583 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 584 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 585 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 586 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 587 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 588 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 589 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 590 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 591 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 592 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 593 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 594 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 595 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 596 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 597 | Loaded | No site in the sheet: loaded against "Site not given (history load)" |
| Delivery | 597 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 598 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 599 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 600 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 601 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 602 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 603 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 604 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 605 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 606 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 607 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 608 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 609 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 614 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 615 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 616 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 617 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 627 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 632 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 633 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 633 | Loaded | Remark names items that are not in the item master (not loaded): Era plug 55 |
| Delivery | 634 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 635 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 636 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 637 | Loaded | Remark names items that are not in the item master (not loaded): Time Card 100 |
| Delivery | 638 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 639 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 640 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 641 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 642 | Loaded | Date year corrected 2025-05-29 -> 2026-05-29 (row is in the 2026-27 part of the sheet) |
| Delivery | 642 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 646 | Loaded | Date year corrected 2062-06-01 -> 2026-06-01 |
| Delivery | 646 | Loaded | Remark names items that are not in the item master (not loaded): ID card 10 Nos |
| Delivery | 648 | Not loaded | No uniform quantities (Ura villa; remark: Safare(42-1,44-3)) |
| Delivery | 653 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 654 | Loaded | Remark names items that are not in the item master (not loaded): Stationary Value - 10425 |
| Delivery | 655 | Loaded | Remark: 10 sizeshoe pending |
| Delivery | 656 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 657 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 658 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 661 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 662 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 663 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 664 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 665 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 666 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 667 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 668 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 669 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 670 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 676 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 677 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 678 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 701 | Loaded | Remark names items that are not in the item master (not loaded): 15 ID Card |
| Delivery | 706 | Loaded | Remark names items that are not in the item master (not loaded): 25 ID Card |
| Delivery | 708 | Loaded | Remark names items that are not in the item master (not loaded): 200 Time Card |
| Delivery | 713 | Loaded | Remark names items that are not in the item master (not loaded): 2 ID Card |
| Delivery | 717 | Loaded | Remark names items that are not in the item master (not loaded): 5 Service Request- Assigning Form |
| Delivery | 749 | Loaded | Remark names items that are not in the item master (not loaded): 2 Jain Form,2 Id Card |
| Delivery | 753 | Loaded | Remark names items that are not in the item master (not loaded): 2 ID Card set |
| Delivery | 755 | Loaded | Date year corrected 2023-08-06 -> 2026-08-06 (row is in the 2026-27 part of the sheet) |
| Delivery | 755 | Loaded | Remark names items that are not in the item master (not loaded): one ID Card set |
| Delivery | 763 | Loaded | Remark names items that are not in the item master (not loaded): Cup |
| Delivery | 764 | Loaded | Remark names items that are not in the item master (not loaded): Track Pant(L-14,XL-30,2xl-28,3XL-2) |
| Delivery | 775 | Loaded | Remark names items that are not in the item master (not loaded): 10 ID Card Set |
| Delivery | 789 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 790 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 791 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 792 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 793 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 794 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 795 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 796 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 797 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 798 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 799 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 800 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 801 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 803 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 804 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 805 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 806 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 807 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 808 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 809 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 810 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 811 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 812 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 813 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 814 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 815 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 816 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 817 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 818 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 819 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 820 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 821 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 822 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 823 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 824 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 825 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 826 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 827 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 828 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 829 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 830 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 831 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 832 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 833 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 834 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 835 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 836 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 837 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 838 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 839 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 840 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 841 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 842 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 843 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 844 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 845 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 846 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 847 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 849 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 850 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 851 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 852 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 853 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 854 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 855 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 856 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 857 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 858 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 871 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 872 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 874 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 875 | Loaded | Remark names items that are not in the item master (not loaded): 10 ID Card Set |
| Delivery | 877 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 882 | Loaded | Remark: Uniform will be not return |
| Delivery | 884 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 885 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 886 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 887 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 888 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 889 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 892 | Loaded | Remark names items that are not in the item master (not loaded): 5 Rain Coat |
| Delivery | 893 | Not loaded | No uniform quantities (DRA Trinity; remark: 1 Rain Coat) |
| Delivery | 894 | Not loaded | No uniform quantities (Olympic Crystel & Diemo; remark: 1 Rain Coat) |
| Delivery | 895 | Not loaded | No uniform quantities (SuryaTej; remark: 3 Rain Coat) |
| Delivery | 898 | Not loaded | No uniform quantities (Staff Rain Coat; remark: 20 Rain Coat XXL & XL 10*10) |
| Delivery | 899 | Not loaded | No uniform quantities (Staff Rain Coat; remark: 20 Rain Coat XXL & XL 10*10) |
| Delivery | 905 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 906 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 907 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 908 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 909 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 919 | Loaded | Remark names items that are not in the item master (not loaded): 20 Join form,20 ID Set |
| Delivery | 923 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Delivery | 924 | Loaded | No delivery status in the sheet (loaded as Delivered) |
| Receipt | 67 | Loaded | "Return" from Good Wood Resident: loaded as a site return (Received, reusable), not a purchase |
| Receipt | 81 | Loaded | Date year corrected 2028-10-27 -> 2026-10-27 |

## Remapped by remark
| Row | Column | Loaded as | Qty | Why |
|---|---|---|---|---|
| 618 | Shirt(Full) 38 | Shirt (Security) 38 | 5 | remark "Security Shirt-36-8/38-8,40-9,42-10,44-10(Security cap-10)" |
| 618 | Shirt(Full) 40 | Shirt (Security) 40 | 5 | remark "Security Shirt-36-8/38-8,40-9,42-10,44-10(Security cap-10)" |
| 618 | Shirt(Full) 42 | Shirt (Security) 42 | 10 | remark "Security Shirt-36-8/38-8,40-9,42-10,44-10(Security cap-10)" |
| 618 | Shirt(Full) 44 | Shirt (Security) 44 | 10 | remark "Security Shirt-36-8/38-8,40-9,42-10,44-10(Security cap-10)" |
| 618 | Shirt(Full) 46 | Shirt (Security) 46 | 6 | remark "Security Shirt-36-8/38-8,40-9,42-10,44-10(Security cap-10)" |
| 642 | Shirt(Half) 38 | Shirt (Half Sleeve Grey (L&T)) 38 | 10 | remark "Shirt Grey Colour" |
| 642 | Shirt(Half) 40 | Shirt (Half Sleeve Grey (L&T)) 40 | 8 | remark "Shirt Grey Colour" |
| 642 | Shirt(Half) 42 | Shirt (Half Sleeve Grey (L&T)) 42 | 4 | remark "Shirt Grey Colour" |
| 642 | Shirt(Half) 44 | Shirt (Half Sleeve Grey (L&T)) 44 | 4 | remark "Shirt Grey Colour" |
| 881 | Safety Shoe (Double Density) 8 | Safety Shoe (Double Density ESR (Sona)) 8 | 1 | remark "ESR shoe -2" |
| 881 | Safety Shoe (Double Density) 10 | Safety Shoe (Double Density ESR (Sona)) 10 | 1 | remark "ESR shoe -2" |
| 885 | Shirt(Half) 36 | Shirt (Half Sleeve Grey (L&T)) 36 | 1 | remark "Grey Shirt" |
| 885 | Shirt(Half) 38 | Shirt (Half Sleeve Grey (L&T)) 38 | 7 | remark "Grey Shirt" |
| 885 | Shirt(Half) 40 | Shirt (Half Sleeve Grey (L&T)) 40 | 9 | remark "Grey Shirt" |
| 885 | Shirt(Half) 42 | Shirt (Half Sleeve Grey (L&T)) 42 | 2 | remark "Grey Shirt" |

## Reorder levels changed (93)
From the issues of Apr-Sep 2026: level = 1.5 x monthly average (min 5, multiple of 5), quantity = 2 x monthly average (min 10, multiple of 10).

| SKU | Item | Size | Issued Apr-Sep | Old level | New level | Old qty | New qty |
|---|---|---|---|---|---|---|---|
| UNI-001 | Shirt (Full Sleeve) | 32 | 0 | 5 | 0 | 10 | 0 |
| UNI-003 | Shirt (Full Sleeve) | 36 | 33 | 15 | 10 | 20 | 20 |
| UNI-004 | Shirt (Full Sleeve) | 38 | 74 | 30 | 20 | 40 | 30 |
| UNI-005 | Shirt (Full Sleeve) | 40 | 79 | 30 | 20 | 40 | 30 |
| UNI-010 | Shirt (Half Sleeve) | 34 | 38 | 15 | 10 | 20 | 20 |
| UNI-012 | Shirt (Half Sleeve) | 38 | 298 | 85 | 75 | 110 | 100 |
| UNI-013 | Shirt (Half Sleeve) | 40 | 288 | 80 | 75 | 110 | 100 |
| UNI-014 | Shirt (Half Sleeve) | 42 | 224 | 45 | 60 | 60 | 80 |
| UNI-016 | Shirt (Half Sleeve) | 46 | 39 | 5 | 10 | 10 | 20 |
| UNI-017 | Pant (Blue) | 28 | 121 | 40 | 35 | 60 | 50 |
| UNI-018 | Pant (Blue) | 30 | 188 | 65 | 50 | 90 | 70 |
| UNI-019 | Pant (Blue) | 32 | 391 | 130 | 100 | 170 | 140 |
| UNI-020 | Pant (Blue) | 34 | 478 | 160 | 120 | 220 | 160 |
| UNI-021 | Pant (Blue) | 36 | 485 | 135 | 125 | 180 | 170 |
| UNI-023 | Pant (Blue) | 40 | 170 | 50 | 45 | 70 | 60 |
| UNI-024 | Pant (Blue) | 42 | 117 | 20 | 30 | 30 | 40 |
| UNI-025 | Pant (Blue) | 44 | 55 | 10 | 15 | 10 | 20 |
| UNI-029 | Pant (Black) | 32 | 143 | 25 | 40 | 40 | 50 |
| UNI-030 | Pant (Black) | 34 | 193 | 30 | 50 | 40 | 70 |
| UNI-032 | Pant (Black) | 38 | 66 | 15 | 20 | 20 | 30 |
| UNI-033 | Pant (Black) | 40 | 42 | 10 | 15 | 10 | 20 |
| UNI-034 | Pant (Black) | 42 | 38 | 10 | 10 | 10 | 20 |
| UNI-037 | T-Shirt (Blue) | S | 77 | 25 | 20 | 30 | 30 |
| UNI-038 | T-Shirt (Blue) | M | 502 | 135 | 130 | 180 | 170 |
| UNI-039 | T-Shirt (Blue) | L | 625 | 155 | 160 | 210 | 210 |
| UNI-040 | T-Shirt (Blue) | XL | 597 | 145 | 150 | 200 | 200 |
| UNI-041 | T-Shirt (Blue) | XXL | 337 | 80 | 85 | 110 | 120 |
| UNI-042 | T-Shirt (Blue) | 3XL | 140 | 25 | 35 | 30 | 50 |
| UNI-043 | T-Shirt (Blue) | 4XL | 21 | 5 | 10 | 10 | 10 |
| UNI-046 | T-Shirt (Maroon) | M | 187 | 35 | 50 | 50 | 70 |
| UNI-047 | T-Shirt (Maroon) | L | 217 | 30 | 55 | 40 | 80 |
| UNI-048 | T-Shirt (Maroon) | XL | 175 | 25 | 45 | 40 | 60 |
| UNI-049 | T-Shirt (Maroon) | XXL | 86 | 20 | 25 | 30 | 30 |
| UNI-050 | T-Shirt (Maroon) | 3XL | 39 | 5 | 10 | 10 | 20 |
| UNI-053 | T-Shirt (Green) | M | 51 | 5 | 15 | 10 | 20 |
| UNI-054 | T-Shirt (Green) | L | 40 | 5 | 10 | 10 | 20 |
| UNI-055 | T-Shirt (Green) | XL | 32 | 5 | 10 | 10 | 20 |
| UNI-056 | T-Shirt (Green) | XXL | 24 | 5 | 10 | 10 | 10 |
| UNI-058 | T-Shirt (Green) | 4XL | 0 | 5 | 0 | 10 | 0 |
| UNI-059 | Coat (Maroon) | S | 0 | 5 | 0 | 10 | 0 |
| UNI-060 | Coat (Maroon) | M | 0 | 15 | 0 | 20 | 0 |
| UNI-061 | Coat (Maroon) | L | 0 | 20 | 0 | 30 | 0 |
| UNI-062 | Coat (Maroon) | XL | 0 | 20 | 0 | 30 | 0 |
| UNI-063 | Coat (Maroon) | 2XL | 0 | 10 | 0 | 20 | 0 |
| UNI-064 | Coat (Maroon) | 3XL | 0 | 5 | 0 | 10 | 0 |
| UNI-069 | Coat (Grey with Pink) | 2XL | 56 | 20 | 15 | 30 | 20 |
| UNI-071 | Coat (Green) | 34 | 0 | 5 | 0 | 10 | 0 |
| UNI-072 | Coat (Green) | 36 | 0 | 5 | 0 | 10 | 0 |
| UNI-073 | Coat (Green) | 38 | 1 | 10 | 5 | 20 | 10 |
| UNI-074 | Coat (Green) | 40 | 3 | 10 | 5 | 10 | 10 |
| UNI-076 | Coat (Green) | 44 | 0 | 5 | 0 | 10 | 0 |
| UNI-077 | Coat (Green) | 46 | 0 | 5 | 0 | 10 | 0 |
| UNI-080 | Chudithar | L | 113 | 20 | 30 | 30 | 40 |
| UNI-082 | Chudithar | XXL | 220 | 35 | 55 | 50 | 80 |
| UNI-083 | Chudithar | 3XL | 124 | 15 | 35 | 20 | 50 |
| UNI-084 | Chudithar | 4XL | 39 | 5 | 10 | 10 | 20 |
| UNI-087 | Safety Shoe (Double Density) | 6 | 18 | 15 | 5 | 20 | 10 |
| UNI-088 | Safety Shoe (Double Density) | 7 | 118 | 35 | 30 | 50 | 40 |
| UNI-089 | Safety Shoe (Double Density) | 8 | 256 | 80 | 65 | 110 | 90 |
| UNI-090 | Safety Shoe (Double Density) | 9 | 358 | 80 | 90 | 110 | 120 |
| UNI-091 | Safety Shoe (Double Density) | 10 | 240 | 50 | 60 | 70 | 80 |
| UNI-092 | Safety Shoe (Double Density) | 11 | 106 | 15 | 30 | 20 | 40 |
| UNI-096 | Safety Shoe (Normal) | 7 | 24 | 10 | 10 | 20 | 10 |
| UNI-097 | Safety Shoe (Normal) | 8 | 57 | 30 | 15 | 40 | 20 |
| UNI-100 | Safety Shoe (Normal) | 11 | 26 | 5 | 10 | 10 | 10 |
| UNI-103 | Ladies Safety Shoe (Normal) | 5 | 20 | 10 | 5 | 10 | 10 |
| UNI-104 | Ladies Safety Shoe (Normal) | 6 | 17 | 10 | 5 | 10 | 10 |
| UNI-105 | Ladies Safety Shoe (Normal) | 7 | 27 | 15 | 10 | 20 | 10 |
| UNI-106 | Ladies Safety Shoe (Normal) | 8 | 17 | 10 | 5 | 20 | 10 |
| UNI-110 | Ladies Shoe (Canvas) | 6 | 44 | 10 | 15 | 10 | 20 |
| UNI-111 | Ladies Shoe (Canvas) | 7 | 52 | 10 | 15 | 10 | 20 |
| UNI-112 | Ladies Shoe (Canvas) | 8 | 29 | 5 | 10 | 10 | 10 |
| UNI-113 | Ladies Shoe (Canvas) | 9 | 28 | 5 | 10 | 10 | 10 |
| UNI-114 | Helmet | Free | 78 | 40 | 20 | 50 | 30 |
| UNI-115 | Goggles | Free | 217 | 40 | 55 | 50 | 80 |
| UNI-117 | Gloves | Free | 18 | 10 | 5 | 10 | 10 |
| UNI-118 | Earplug | Free | 0 | 5 | 0 | 10 | 0 |
| UNI-119 | Coat (Maroon) | 34 | 0 | 5 | 0 | 10 | 0 |
| UNI-120 | Coat (Maroon) | 36 | 0 | 5 | 0 | 10 | 0 |
| UNI-121 | Coat (Maroon) | 38 | 0 | 5 | 0 | 10 | 0 |
| UNI-122 | Coat (Maroon) | 40 | 0 | 5 | 0 | 10 | 0 |
| UNI-123 | Coat (Maroon) | 42 | 0 | 5 | 0 | 10 | 0 |
| UNI-124 | Coat (Maroon) | 44 | 0 | 5 | 0 | 10 | 0 |
| UNI-125 | Coat (Maroon) | 46 | 0 | 5 | 0 | 10 | 0 |
| UNI-126 | Shirt (Security) | 38 | 5 | 0 | 5 | 0 | 10 |
| UNI-127 | Shirt (Security) | 40 | 5 | 0 | 5 | 0 | 10 |
| UNI-128 | Shirt (Security) | 42 | 10 | 0 | 5 | 0 | 10 |
| UNI-129 | Shirt (Security) | 44 | 10 | 0 | 5 | 0 | 10 |
| UNI-130 | Shirt (Security) | 46 | 6 | 0 | 5 | 0 | 10 |
| UNI-131 | Shirt (Half Sleeve Grey (L&T)) | 38 | 10 | 0 | 5 | 0 | 10 |
| UNI-132 | Shirt (Half Sleeve Grey (L&T)) | 40 | 8 | 0 | 5 | 0 | 10 |
| UNI-133 | Shirt (Half Sleeve Grey (L&T)) | 42 | 4 | 0 | 5 | 0 | 10 |
| UNI-134 | Shirt (Half Sleeve Grey (L&T)) | 44 | 4 | 0 | 5 | 0 | 10 |

## Requesters and site managers (spellings merged)
| Kind | Name | Spellings |
|---|---|---|
| Requester | Karthikeyan | Karthikeyan / Karthikeyan K / Karthik / karthikeyan / Karthikeyan.K / Karthikeyan.M |
| Requester | Dhanasekar | Dhanasekar / Dhana Sekaran K |
| Requester | Vinoth Kumar | Vinoth kumar / Vinoth Kumar |
| Requester | Udya Kumar | Udya kumar / udyakumar |
| Requester | Joseph Raj | Joseph raj / Joseph |
| Requester | Balamurugan | Balamurugan / V.Balamurugan |
| Requester | Yacob | Yacob / Yacob raj |
| Requester | Jaya Priya | Jayapriya / Jaya Priya |
| Requester | Ganesh Mani | Ganesh mani / Ganesh Mani |
| Requester | Srimynthan S | Srimynthan / Srimynthan S |
| Requester | Bharathi | Bharathi / Bharathi MWC / Bharath |
| Requester | Arun Yogesh | Arun yogesh / Arun |
| Requester | Purushothaman | Purusothaman / Purushothaman |
| Requester | Naveen Kumar | Naveen Kumar / Naveen / Mr.Naveenkumar / Naveenkumar / Naveenkumar S |
| Requester | Jaya Sakthivel | Jaya sakthivel / Jaysakthivel |
| Requester | Karthic K | Karthick .B / Karthic K / karthick / Karthick / karthick b |
| Requester | Saravanakumar | Saravana kumar / Saravanakumar |
| Requester | Vigneshwaran | Vigneshwaran / Vignesh |
| Requester | Vasanth | Vasanth / Vasanth Kumar Safety |
| Requester | Raja.P | Raja.P / Raja P |
| Requester | H.Senthil Murugan | H.Senthil Murugan / Senthil |
| Requester | Shobana | Shobana / Shobana(K.Surjith kumar) |
| Requester | Rajesh | Rajesh / S.Rajesh |
| Requester | Vijay Kumar | Vijay Kumar / Vijay |
| Requester | Kumarran | Kumarran / Kumaran |
| Requester | Udaya Kumar | Udayakumar / Udaya Kumar |
| Requester | R.Rajkumar | Rajkumar / R.Rajkumar |
| Requester | Gopal | Nandha Gopal / Gopal |
| Requester | S.Saravanan | S.Saravanan / Saravanan |
| Site manager | Ganesh Mani | Ganesh mani / Ganesh Mani |
| Site manager | Dhanasekar | Dhanasekar / Dhanasekar R |
| Site manager | Yacob | Yacob / Yacob Raj |
| Site manager | Udayakumar | Udaya kumar / Udakumar / Udayakumar |
| Site manager | Kathirvel | Kathirvel / kathirvel / kathir vel |
| Site manager | Prakash | Prakash / prakash |
| Site manager | Kathikeyan. M | Kathikeyan / Kathikeyan. M |
| Site manager | Purushothaman | Purusothaman / Purushothaman |
| Site manager | Durai | Serma Durai / Durai |
| Site manager | Karthikeyan | Karthikeyan / karthikeyan / Karthikeyan M / Karthikeyan.M / Karthikeyan.k |
| Site manager | Udya Kumar | Udya kumar / Udyakumar / udyakumar |
| Site manager | Mr.Naveenkumar | Mr.Naveenkumar / Naveenkumar / Naveenkumar S / Naveen Kumar / naveen Kumar |
| Site manager | Karthic K | Karthic K / Karthick / karthickeyan |
| Site manager | Srimynthan S | Srimynthan / Srimynthan S |
| Site manager | Dhanush | Dhanush / Dhanush HR |
| Site manager | S.Rajesh | Rajesh / S.Rajesh |

## Notes
- Site "Royal Enfield - Oragadam" is inactive but matched "RE Oragadam PS-1 & PS-2"; it was kept inactive.

The full per-SKU reconciliation (all SKUs, physical, receipts, issues, derived opening, adjustment, note) is in `docs/data-load-2026-12-report.xlsx`.