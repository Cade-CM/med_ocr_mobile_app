-- Allow selecting the knight pet species.
ALTER TABLE public.pets
DROP CONSTRAINT IF EXISTS pets_species_check;

ALTER TABLE public.pets
ADD CONSTRAINT pets_species_check
CHECK (species IN ('bunny', 'cat', 'dog', 'dragon', 'knight'));
