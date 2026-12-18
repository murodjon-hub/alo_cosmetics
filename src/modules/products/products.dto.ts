import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const MAX_EXTRA_CATEGORIES = 20;

export class VariantInputDto {
  @IsInt()
  @Min(1)
  @Max(5000)
  sizeMl: number;

  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  price: number;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stock: number;
}

export class CreateProductDto {
  @IsUUID()
  categoryId: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_EXTRA_CATEGORIES)
  @IsUUID('all', { each: true })
  extraCategoryIds?: string[];

  @IsString()
  @Length(2, 128)
  name: string;

  @IsString()
  @Length(1, 64)
  brand: string;

  @IsString()
  @MaxLength(2000)
  description: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  photoFileId?: string;

  @ValidateNested({ each: true })
  @Type(() => VariantInputDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  variants: VariantInputDto[];
}

export class UpdateProductDto {
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_EXTRA_CATEGORIES)
  @IsUUID('all', { each: true })
  extraCategoryIds?: string[];

  @IsOptional()
  @IsString()
  @Length(2, 128)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  photoFileId?: string;
}

export class UpdateVariantDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  price?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stock?: number;
}

/**
 * Parse admin variant lines: one variant per line, "<size> <price> <stock>", e.g.
 *   30 85000 10
 *   100ml 150000 3
 * Price is in major units and is converted with the provided parser.
 */
export function parseVariantLines(
  text: string,
  parsePrice: (raw: string) => number | null,
): VariantInputDto[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0 || lines.length > 10) return null;
  const result: VariantInputDto[] = [];
  const seen = new Set<number>();
  for (const line of lines) {
    const match = /^(\d{1,4})\s*(?:ml)?\s+([\d\s.,']+?)\s+(\d{1,7})$/i.exec(line);
    if (!match) return null;
    const sizeMl = Number(match[1]);
    const price = parsePrice(match[2]);
    const stock = Number(match[3]);
    if (!sizeMl || price === null || seen.has(sizeMl)) return null;
    seen.add(sizeMl);
    result.push({ sizeMl, price, stock });
  }
  return result.sort((a, b) => a.sizeMl - b.sizeMl);
}
