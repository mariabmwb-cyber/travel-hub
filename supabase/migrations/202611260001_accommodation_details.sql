-- Prepared only. Apply after review/approval. No existing rows are rewritten.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS accommodation_details jsonb;
-- Calendar dates and optional local clock times belong here, not in timestamptz.
-- Existing title/provider/location/confirmation_number/price/currency/notes/source fields are reused.
DO $$ BEGIN
  IF (SELECT atttypid <> 'jsonb'::regtype FROM pg_attribute WHERE attrelid = 'public.bookings'::regclass AND attname = 'accommodation_details' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Existing accommodation_details column is not jsonb. Review before applying.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bookings'::regclass AND conname = 'bookings_accommodation_details_object') THEN
    ALTER TABLE public.bookings ADD CONSTRAINT bookings_accommodation_details_object
      CHECK (accommodation_details IS NULL OR jsonb_typeof(accommodation_details) = 'object');
  END IF;
END $$;
COMMENT ON COLUMN public.bookings.accommodation_details IS 'Hotel calendar dates, optional hotel-local clock times, city/address and explicit cancellation conditions. No timezone is inferred. Validated by application.';
-- Existing bookings ownership RLS and Gmail source unique indexes remain unchanged.
COMMIT;
