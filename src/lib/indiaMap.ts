/** The India atlas's places, in its 600 × 676 drawing. The land itself is
 * public/maps/india-geography.svg, drawn with this projection. */
export const projectIndia = (longitude: number, latitude: number) => ({
  x: 40 + (longitude - 67) * 15.8,
  y: 76 + (37.8 - latitude) * 17.5,
});

const place = (
  name: string,
  state: string,
  longitude: number,
  latitude: number,
) => ({ name, state, ...projectIndia(longitude, latitude) });

/** Pinned, and joined by thread in this order. Each pin leans (`rotation`,
 * degrees) so that its cap stays over its own state where it can. */
export const pins = [
  { ...place("Kolkata", "West Bengal", 88.36304, 22.56263), rotation: -9 },
  { ...place("Ooty", "Tamil Nadu", 76.69521, 11.4134), rotation: 60 },
  { ...place("Kochi", "Kerala", 76.26022, 9.93988), rotation: -4 },
  { ...place("New Delhi", "Delhi", 77.2148, 28.62137), rotation: 11 },
  {
    ...place("Dharamshala", "Himachal Pradesh", 76.32013, 32.22006),
    rotation: 60,
  },
  { ...place("Bengaluru", "Karnataka", 77.59369, 12.97194), rotation: -35 },
  {
    ...place("Port Blair", "Andaman and Nicobar", 92.74635, 11.66613),
    rotation: -4,
  },
  { ...place("Bhubaneswar", "Odisha", 85.83385, 20.27241), rotation: 11 },
];

/** Marked with an X. */
export const crosses = [
  place("Mumbai", "Maharashtra", 72.88261, 19.07283),
  place("Visakhapatnam", "Andhra Pradesh", 83.20161, 17.68009),
  place("Chennai", "Tamil Nadu", 80.27847, 13.08784),
  place("Darjiling", "West Bengal", 88.26667, 27.03333),
  place("Shillong", "Meghalaya", 91.88313, 25.56892),
  place("Pune", "Maharashtra", 73.85535, 18.51957),
  place("Jaipur", "Rajasthan", 75.78781, 26.91962),
  place("Mormugao", "Goa", 73.81491, 15.38914),
  place("Itanagar", "Arunachal Pradesh", 93.60987, 27.08694),
];

/** Other cities the atlas prints: name, longitude, latitude, major. */
export const indiaCities = [
  ["New Delhi", 77.21, 28.61, 1],
  ["Mumbai", 72.88, 19.08, 1],
  ["Kolkata", 88.36, 22.57, 1],
  ["Chennai", 80.27, 13.08, 1],
  ["Bengaluru", 77.59, 12.97, 1],
  ["Hyderabad", 78.49, 17.39, 1],
  ["Ahmedabad", 72.57, 23.02, 1],
  ["Jaipur", 75.79, 26.91, 1],
  ["Srinagar", 74.8, 34.08, 0],
  ["Leh", 77.58, 34.15, 0],
  ["Jammu", 74.86, 32.73, 0],
  ["Shimla", 77.17, 31.1, 0],
  ["Amritsar", 74.87, 31.63, 0],
  ["Chandigarh", 76.78, 30.73, 0],
  ["Dehradun", 78.03, 30.32, 0],
  ["Agra", 78.01, 27.18, 0],
  ["Lucknow", 80.95, 26.85, 0],
  ["Varanasi", 82.97, 25.32, 0],
  ["Patna", 85.14, 25.61, 0],
  ["Gaya", 85.0, 24.8, 0],
  ["Jaisalmer", 70.91, 26.92, 0],
  ["Jodhpur", 73.02, 26.24, 0],
  ["Udaipur", 73.68, 24.58, 0],
  ["Bhuj", 69.67, 23.24, 0],
  ["Rajkot", 70.8, 22.3, 0],
  ["Surat", 72.83, 21.17, 0],
  ["Vadodara", 73.18, 22.31, 0],
  ["Indore", 75.86, 22.72, 0],
  ["Bhopal", 77.41, 23.26, 0],
  ["Jabalpur", 79.93, 23.18, 0],
  ["Nagpur", 79.09, 21.15, 0],
  ["Pune", 73.86, 18.52, 0],
  ["Nashik", 73.79, 20.0, 0],
  ["Raipur", 81.63, 21.25, 0],
  ["Ranchi", 85.31, 23.34, 0],
  ["Bhubaneswar", 85.82, 20.3, 0],
  ["Puri", 85.83, 19.81, 0],
  ["Visakhapatnam", 83.22, 17.69, 0],
  ["Vijayawada", 80.65, 16.51, 0],
  ["Panaji", 73.83, 15.49, 0],
  ["Mangaluru", 74.84, 12.91, 0],
  ["Mysuru", 76.64, 12.3, 0],
  ["Kochi", 76.27, 9.93, 0],
  ["Madurai", 78.12, 9.93, 0],
  ["Thiruvananthapuram", 76.94, 8.52, 0],
  ["Kanyakumari", 77.54, 8.09, 0],
  ["Coimbatore", 76.96, 11.02, 0],
  ["Guwahati", 91.74, 26.14, 0],
  ["Shillong", 91.88, 25.58, 0],
  ["Gangtok", 88.61, 27.33, 0],
  ["Darjeeling", 88.26, 27.04, 0],
  ["Imphal", 93.94, 24.82, 0],
  ["Aizawl", 92.72, 23.73, 0],
  ["Agartala", 91.29, 23.83, 0],
  ["Kohima", 94.11, 25.67, 0],
  ["Itanagar", 93.62, 27.08, 0],
  ["Dibrugarh", 94.91, 27.47, 0],
  ["Port Blair", 92.73, 11.62, 0],
] as const;
