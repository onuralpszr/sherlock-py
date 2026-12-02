# Dataset report

Images: 3399 (train 2745, val 332, test 322), hard negatives with empty labels: 480, boxes: 24557, dropped empty scenes: 1.

Look-alike boxes removed from hard-negative scenes (sticky notes taken for evidence markers, blank paper for letters, ...): 796.

Scene kinds: closeup 708, negative 690, person 571, desk 484, room 481, cctv 292, small 173.

VLM check of borderline boxes: ceramic_cini 338, ceramic_none 49, ceramic_vase 52, no 9485, yes 7850.

| id | class | boxes | train | val | test | images |
|---:|---|---:|---:|---:|---:|---:|
| 0 | person | 4381 | 3438 | 502 | 441 | 1759 |
| 1 | hat | 623 | 489 | 73 | 61 | 478 |
| 2 | glasses | 718 | 568 | 80 | 70 | 634 |
| 3 | suspect_mask | 571 | 447 | 66 | 58 | 483 |
| 4 | wristwatch | 777 | 611 | 84 | 82 | 676 |
| 5 | phone | 913 | 724 | 94 | 95 | 748 |
| 6 | umbrella | 922 | 730 | 105 | 87 | 734 |
| 7 | magnifying_glass | 636 | 497 | 76 | 63 | 595 |
| 8 | evidence_marker | 1313 | 1064 | 108 | 141 | 744 |
| 9 | stolen_cini | 947 | 784 | 65 | 98 | 605 |
| 10 | vase | 4344 | 3579 | 362 | 403 | 951 |
| 11 | framed_picture | 3459 | 2762 | 375 | 322 | 1069 |
| 12 | safe | 602 | 492 | 46 | 64 | 539 |
| 13 | case_file | 964 | 764 | 101 | 99 | 480 |
| 14 | letter | 1155 | 925 | 103 | 127 | 663 |
| 15 | footprint | 999 | 821 | 105 | 73 | 368 |
| 16 | fingerprint | 650 | 515 | 74 | 61 | 486 |
| 17 | tiny_key | 583 | 498 | 43 | 42 | 423 |

Sanity grids per class are in `sanity/` (boxes of the class are drawn thicker).
