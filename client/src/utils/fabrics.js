// Shared fabric descriptions and care guidance used across Home and Product Detail pages.
export const FABRIC_NOTES = {
    cotton: "Soft, breathable, easy to wash. The everyday pick for Hyderabad heat.",
    polyester: "Holds its shape and crease, dries fast, barely wrinkles.",
    denim: "Heavy twill cotton that takes a beating and looks better for it.",
    wool: "Warm with a clean drape. For formal days and cool evenings.",
    linen: "Loose weave that breathes. Made for summer.",
    oxford: "Basket weave with body. Holds a crisp collar all day.",
    twill: "Diagonal weave that drapes well and shrugs off creases.",
    satin: "Smooth with a soft sheen. For weddings and late evenings.",
};

const FABRIC_CARE = {
    cotton: "Gentle machine wash cold with like colours. Line dry in shade; medium iron.",
    polyester: "Cold machine wash, low spin. Hang dry; low-heat steam or cool iron.",
    denim: "Wash inside out in cold water separately. Line dry in shade to preserve colour.",
    wool: "Dry clean recommended. Steam gently and store on a broad hanger.",
    linen: "Cold gentle wash or dry clean. Line dry; iron slightly damp for a crisp finish.",
    oxford: "Machine wash cold on gentle cycle. Hang dry and warm iron along the placket.",
    twill: "Gentle machine wash cold, no bleach. Line dry and medium iron.",
    satin: "Dry clean or cold hand wash inside out. Never wring; cool iron on reverse.",
};

export function fabricNoteFor(fabric) {
    if (!fabric) return "";
    return FABRIC_NOTES[String(fabric).trim().toLowerCase()] || "";
}

export function fabricCareFor(fabric) {
    const key = String(fabric || "").trim().toLowerCase();
    return FABRIC_CARE[key] || "Gentle machine wash cold or dry clean. Do not bleach; line dry in shade.";
}
