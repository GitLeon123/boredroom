/// Documentation entry for Cellmate's formula bar autocomplete and help tooltips.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FunctionDoc {
    pub name: &'static str,
    pub signature: &'static str,
    pub category: &'static str,
    pub summary: &'static str,
    pub example: &'static str,
}

/// Complete catalog of built-in Cellmate spreadsheet functions.
pub const FUNCTION_CATALOG: &[FunctionDoc] = &[
    // Math & Stats
    FunctionDoc {
        name: "SUM",
        signature: "SUM(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Adds all numeric values and cell ranges.",
        example: "=SUM(B2:B10)",
    },
    FunctionDoc {
        name: "AVERAGE",
        signature: "AVERAGE(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Calculates the arithmetic mean of numeric arguments.",
        example: "=AVERAGE(B2:B10)",
    },
    FunctionDoc {
        name: "AVG",
        signature: "AVG(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Shorthand alias for AVERAGE.",
        example: "=AVG(B2:B10)",
    },
    FunctionDoc {
        name: "MIN",
        signature: "MIN(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Returns the smallest numeric value in the arguments.",
        example: "=MIN(B2:B10)",
    },
    FunctionDoc {
        name: "MAX",
        signature: "MAX(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Returns the largest numeric value in the arguments.",
        example: "=MAX(B2:B10)",
    },
    FunctionDoc {
        name: "COUNT",
        signature: "COUNT(value1, [value2], ...)",
        category: "Math & Stats",
        summary: "Counts how many cells or arguments contain numbers.",
        example: "=COUNT(A1:A20)",
    },
    FunctionDoc {
        name: "COUNTA",
        signature: "COUNTA(value1, [value2], ...)",
        category: "Math & Stats",
        summary: "Counts how many cells or arguments are not empty.",
        example: "=COUNTA(A1:A20)",
    },
    FunctionDoc {
        name: "COUNTBLANK",
        signature: "COUNTBLANK(range)",
        category: "Math & Stats",
        summary: "Counts empty cells inside a range.",
        example: "=COUNTBLANK(A1:A20)",
    },
    FunctionDoc {
        name: "MEDIAN",
        signature: "MEDIAN(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Returns the middle value of a set of numbers.",
        example: "=MEDIAN(B2:B10)",
    },
    FunctionDoc {
        name: "PRODUCT",
        signature: "PRODUCT(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Multiplies all numeric values and ranges together.",
        example: "=PRODUCT(A1:A5)",
    },
    FunctionDoc {
        name: "ROUND",
        signature: "ROUND(number, num_digits)",
        category: "Math & Stats",
        summary: "Rounds a number to the specified number of digits.",
        example: "=ROUND(3.14159, 2)",
    },
    FunctionDoc {
        name: "ROUNDUP",
        signature: "ROUNDUP(number, num_digits)",
        category: "Math & Stats",
        summary: "Rounds a number away from zero to the specified digits.",
        example: "=ROUNDUP(3.141, 2)",
    },
    FunctionDoc {
        name: "ROUNDDOWN",
        signature: "ROUNDDOWN(number, num_digits)",
        category: "Math & Stats",
        summary: "Rounds a number toward zero to the specified digits.",
        example: "=ROUNDDOWN(3.149, 2)",
    },
    FunctionDoc {
        name: "ABS",
        signature: "ABS(number)",
        category: "Math & Stats",
        summary: "Returns the absolute value of a number.",
        example: "=ABS(-42)",
    },
    FunctionDoc {
        name: "SQRT",
        signature: "SQRT(number)",
        category: "Math & Stats",
        summary: "Returns the positive square root of a non-negative number.",
        example: "=SQRT(144)",
    },
    FunctionDoc {
        name: "POWER",
        signature: "POWER(number, power)",
        category: "Math & Stats",
        summary: "Raises a number to a given exponent.",
        example: "=POWER(2, 10)",
    },
    FunctionDoc {
        name: "MOD",
        signature: "MOD(number, divisor)",
        category: "Math & Stats",
        summary: "Returns the remainder after dividing a number by a divisor.",
        example: "=MOD(17, 5)",
    },
    FunctionDoc {
        name: "FLOOR",
        signature: "FLOOR(number, [significance])",
        category: "Math & Stats",
        summary: "Rounds a number down to the nearest multiple of significance.",
        example: "=FLOOR(27, 5)",
    },
    FunctionDoc {
        name: "CEILING",
        signature: "CEILING(number, [significance])",
        category: "Math & Stats",
        summary: "Rounds a number up to the nearest multiple of significance.",
        example: "=CEILING(23, 5)",
    },
    FunctionDoc {
        name: "INT",
        signature: "INT(number)",
        category: "Math & Stats",
        summary: "Rounds a number down to the nearest integer.",
        example: "=INT(8.9)",
    },
    FunctionDoc {
        name: "RAND",
        signature: "RAND()",
        category: "Math & Stats",
        summary: "Returns a pseudo-random number in [0, 1).",
        example: "=RAND()",
    },
    FunctionDoc {
        name: "RANDBETWEEN",
        signature: "RANDBETWEEN(bottom, top)",
        category: "Math & Stats",
        summary: "Returns a random integer between bottom and top inclusive.",
        example: "=RANDBETWEEN(1, 100)",
    },
    FunctionDoc {
        name: "PI",
        signature: "PI()",
        category: "Math & Stats",
        summary: "Returns the mathematical constant pi (3.141592653589793).",
        example: "=PI()*R1^2",
    },
    FunctionDoc {
        name: "SUMIF",
        signature: "SUMIF(range, criteria, [sum_range])",
        category: "Math & Stats",
        summary: "Sums cells that satisfy a single criterion.",
        example: "=SUMIF(A2:A10, \"Sales\", B2:B10)",
    },
    FunctionDoc {
        name: "COUNTIF",
        signature: "COUNTIF(range, criteria)",
        category: "Math & Stats",
        summary: "Counts cells inside a range that satisfy a criterion.",
        example: "=COUNTIF(B2:B10, \">1000\")",
    },
    FunctionDoc {
        name: "AVERAGEIF",
        signature: "AVERAGEIF(range, criteria, [average_range])",
        category: "Math & Stats",
        summary: "Averages cells that satisfy a single criterion.",
        example: "=AVERAGEIF(A2:A10, \"Eng\", B2:B10)",
    },
    FunctionDoc {
        name: "SUMIFS",
        signature: "SUMIFS(sum_range, criteria_range1, criteria1, ...)",
        category: "Math & Stats",
        summary: "Sums cells that satisfy multiple criteria.",
        example: "=SUMIFS(C2:C10, A2:A10, \"Q4\", B2:B10, \">500\")",
    },
    FunctionDoc {
        name: "COUNTIFS",
        signature: "COUNTIFS(criteria_range1, criteria1, ...)",
        category: "Math & Stats",
        summary: "Counts cells that satisfy multiple criteria.",
        example: "=COUNTIFS(A2:A10, \"Q4\", B2:B10, \">500\")",
    },
    FunctionDoc {
        name: "SUMPRODUCT",
        signature: "SUMPRODUCT(array1, [array2], ...)",
        category: "Math & Stats",
        summary: "Multiplies corresponding components of ranges and sums the products.",
        example: "=SUMPRODUCT(B2:B5, C2:C5)",
    },
    FunctionDoc {
        name: "STDEV",
        signature: "STDEV(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Estimates sample standard deviation of numeric values.",
        example: "=STDEV(B2:B10)",
    },
    FunctionDoc {
        name: "VAR",
        signature: "VAR(number1, [number2], ...)",
        category: "Math & Stats",
        summary: "Estimates sample variance of numeric values.",
        example: "=VAR(B2:B10)",
    },
    FunctionDoc {
        name: "LOG",
        signature: "LOG(number, [base])",
        category: "Math & Stats",
        summary: "Returns the logarithm of a number to a specified base (default 10).",
        example: "=LOG(8, 2)",
    },
    FunctionDoc {
        name: "LOG10",
        signature: "LOG10(number)",
        category: "Math & Stats",
        summary: "Returns the base-10 logarithm of a positive number.",
        example: "=LOG10(1000)",
    },
    FunctionDoc {
        name: "LN",
        signature: "LN(number)",
        category: "Math & Stats",
        summary: "Returns the natural logarithm of a positive number.",
        example: "=LN(2.71828)",
    },
    FunctionDoc {
        name: "EXP",
        signature: "EXP(number)",
        category: "Math & Stats",
        summary: "Returns e raised to the power of a number.",
        example: "=EXP(1)",
    },
    FunctionDoc {
        name: "SIGN",
        signature: "SIGN(number)",
        category: "Math & Stats",
        summary: "Returns 1 for positive, -1 for negative, and 0 for zero.",
        example: "=SIGN(-12)",
    },
    // Logic
    FunctionDoc {
        name: "IF",
        signature: "IF(logical_test, value_if_true, [value_if_false])",
        category: "Logic",
        summary: "Returns one value if a condition is true and another if false.",
        example: "=IF(B2>1000, \"Over\", \"OK\")",
    },
    FunctionDoc {
        name: "IFS",
        signature: "IFS(cond1, val1, [cond2, val2], ...)",
        category: "Logic",
        summary: "Checks conditions in order and returns the first matching value.",
        example: "=IFS(A1>=90, \"A\", A1>=80, \"B\", TRUE, \"C\")",
    },
    FunctionDoc {
        name: "AND",
        signature: "AND(logical1, [logical2], ...)",
        category: "Logic",
        summary: "Returns TRUE if every argument evaluates to TRUE.",
        example: "=AND(A1>0, B1<100)",
    },
    FunctionDoc {
        name: "OR",
        signature: "OR(logical1, [logical2], ...)",
        category: "Logic",
        summary: "Returns TRUE if any argument evaluates to TRUE.",
        example: "=OR(A1=\"Yes\", B1>50)",
    },
    FunctionDoc {
        name: "NOT",
        signature: "NOT(logical)",
        category: "Logic",
        summary: "Reverses the logical value of its argument.",
        example: "=NOT(A1=0)",
    },
    FunctionDoc {
        name: "XOR",
        signature: "XOR(logical1, [logical2], ...)",
        category: "Logic",
        summary: "Returns logical exclusive OR across all arguments.",
        example: "=XOR(A1>0, B1>0)",
    },
    FunctionDoc {
        name: "IFERROR",
        signature: "IFERROR(value, value_if_error)",
        category: "Logic",
        summary: "Returns fallback value if the expression evaluates to an error.",
        example: "=IFERROR(A1/B1, 0)",
    },
    FunctionDoc {
        name: "IFNA",
        signature: "IFNA(value, value_if_na)",
        category: "Logic",
        summary: "Returns fallback value if the expression evaluates to #N/A.",
        example: "=IFNA(VLOOKUP(\"Bob\", A1:B5, 2, FALSE), \"Missing\")",
    },
    FunctionDoc {
        name: "ISBLANK",
        signature: "ISBLANK(value)",
        category: "Logic",
        summary: "Returns TRUE if a cell is empty.",
        example: "=ISBLANK(A1)",
    },
    FunctionDoc {
        name: "ISNUMBER",
        signature: "ISNUMBER(value)",
        category: "Logic",
        summary: "Returns TRUE if a value is a number.",
        example: "=ISNUMBER(A1)",
    },
    FunctionDoc {
        name: "ISTEXT",
        signature: "ISTEXT(value)",
        category: "Logic",
        summary: "Returns TRUE if a value is text.",
        example: "=ISTEXT(A1)",
    },
    FunctionDoc {
        name: "ISERROR",
        signature: "ISERROR(value)",
        category: "Logic",
        summary: "Returns TRUE if a value is any formula error.",
        example: "=ISERROR(A1/B1)",
    },
    FunctionDoc {
        name: "ISLOGICAL",
        signature: "ISLOGICAL(value)",
        category: "Logic",
        summary: "Returns TRUE if a value is a boolean (TRUE/FALSE).",
        example: "=ISLOGICAL(A1)",
    },
    FunctionDoc {
        name: "SWITCH",
        signature: "SWITCH(expr, val1, res1, [val2, res2], ..., [default])",
        category: "Logic",
        summary: "Matches an expression against a list of values and returns the corresponding result.",
        example: "=SWITCH(A1, \"Q1\", 1, \"Q2\", 2, 0)",
    },
    // Lookup
    FunctionDoc {
        name: "VLOOKUP",
        signature: "VLOOKUP(lookup_value, table_array, col_index, [range_lookup])",
        category: "Lookup",
        summary: "Looks up a value in the first column of a range and returns a value in the same row.",
        example: "=VLOOKUP(\"Coffee\", A2:C10, 3, FALSE)",
    },
    FunctionDoc {
        name: "HLOOKUP",
        signature: "HLOOKUP(lookup_value, table_array, row_index, [range_lookup])",
        category: "Lookup",
        summary: "Looks up a value in the top row of a range and returns a value in the same column.",
        example: "=HLOOKUP(\"Q3\", A1:E4, 3, FALSE)",
    },
    FunctionDoc {
        name: "XLOOKUP",
        signature: "XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])",
        category: "Lookup",
        summary: "Searches a range and returns the matching item from a second range.",
        example: "=XLOOKUP(E1, A2:A10, C2:C10, \"Not found\")",
    },
    FunctionDoc {
        name: "INDEX",
        signature: "INDEX(array, row_num, [col_num])",
        category: "Lookup",
        summary: "Returns the value at a specific 1-based row and column inside a range.",
        example: "=INDEX(A1:C5, 2, 3)",
    },
    FunctionDoc {
        name: "MATCH",
        signature: "MATCH(lookup_value, lookup_array, [match_type])",
        category: "Lookup",
        summary: "Returns the 1-based position of an item in a single row or column range.",
        example: "=MATCH(\"Snacks\", A1:A10, 0)",
    },
    FunctionDoc {
        name: "CHOOSE",
        signature: "CHOOSE(index_num, value1, [value2], ...)",
        category: "Lookup",
        summary: "Selects a value from a list based on a 1-based index.",
        example: "=CHOOSE(2, \"Low\", \"Medium\", \"High\")",
    },
    // Text
    FunctionDoc {
        name: "CONCAT",
        signature: "CONCAT(text1, [text2], ...)",
        category: "Text",
        summary: "Combines text from multiple values and cell ranges.",
        example: "=CONCAT(A1:C1)",
    },
    FunctionDoc {
        name: "CONCATENATE",
        signature: "CONCATENATE(text1, [text2], ...)",
        category: "Text",
        summary: "Joins multiple text strings into one string.",
        example: "=CONCATENATE(A1, \" \", B1)",
    },
    FunctionDoc {
        name: "TEXTJOIN",
        signature: "TEXTJOIN(delimiter, ignore_empty, text1, [text2], ...)",
        category: "Text",
        summary: "Joins text items with a delimiter, optionally skipping empty cells.",
        example: "=TEXTJOIN(\", \", TRUE, A1:A5)",
    },
    FunctionDoc {
        name: "LEN",
        signature: "LEN(text)",
        category: "Text",
        summary: "Returns the number of characters in a text string.",
        example: "=LEN(A1)",
    },
    FunctionDoc {
        name: "LEFT",
        signature: "LEFT(text, [num_chars])",
        category: "Text",
        summary: "Returns the leftmost characters from a text string.",
        example: "=LEFT(A1, 4)",
    },
    FunctionDoc {
        name: "RIGHT",
        signature: "RIGHT(text, [num_chars])",
        category: "Text",
        summary: "Returns the rightmost characters from a text string.",
        example: "=RIGHT(A1, 3)",
    },
    FunctionDoc {
        name: "MID",
        signature: "MID(text, start_num, num_chars)",
        category: "Text",
        summary: "Extracts characters from the middle of a string (1-based start).",
        example: "=MID(\"Boredroom\", 6, 4)",
    },
    FunctionDoc {
        name: "UPPER",
        signature: "UPPER(text)",
        category: "Text",
        summary: "Converts text to uppercase.",
        example: "=UPPER(A1)",
    },
    FunctionDoc {
        name: "LOWER",
        signature: "LOWER(text)",
        category: "Text",
        summary: "Converts text to lowercase.",
        example: "=LOWER(A1)",
    },
    FunctionDoc {
        name: "PROPER",
        signature: "PROPER(text)",
        category: "Text",
        summary: "Capitalizes the first letter of each word.",
        example: "=PROPER(\"chief synergy officer\")",
    },
    FunctionDoc {
        name: "TRIM",
        signature: "TRIM(text)",
        category: "Text",
        summary: "Removes leading/trailing spaces and collapses internal spaces.",
        example: "=TRIM(\"  hello   world  \")",
    },
    FunctionDoc {
        name: "SUBSTITUTE",
        signature: "SUBSTITUTE(text, old_text, new_text, [instance_num])",
        category: "Text",
        summary: "Replaces occurrences of old_text with new_text.",
        example: "=SUBSTITUTE(A1, \"synergy\", \"teamwork\")",
    },
    FunctionDoc {
        name: "FIND",
        signature: "FIND(find_text, within_text, [start_num])",
        category: "Text",
        summary: "Case-sensitive 1-based position of find_text inside within_text.",
        example: "=FIND(\"room\", \"Boredroom\")",
    },
    FunctionDoc {
        name: "SEARCH",
        signature: "SEARCH(find_text, within_text, [start_num])",
        category: "Text",
        summary: "Case-insensitive 1-based search supporting ? and * wildcards.",
        example: "=SEARCH(\"ROOM\", \"Boredroom\")",
    },
    FunctionDoc {
        name: "TEXT",
        signature: "TEXT(value, format_text)",
        category: "Text",
        summary: "Formats a number or serial date according to a format pattern.",
        example: "=TEXT(1234.5, \"$#,##0.00\")",
    },
    FunctionDoc {
        name: "VALUE",
        signature: "VALUE(text)",
        category: "Text",
        summary: "Converts a numeric string (including $ or %) into a number.",
        example: "=VALUE(\"$1,250.50\")",
    },
    // Date & Financial
    FunctionDoc {
        name: "TODAY",
        signature: "TODAY()",
        category: "Date & Financial",
        summary: "Returns the current date as a spreadsheet serial date.",
        example: "=TEXT(TODAY(), \"YYYY-MM-DD\")",
    },
    FunctionDoc {
        name: "NOW",
        signature: "NOW()",
        category: "Date & Financial",
        summary: "Returns the current date and time as a serial date.",
        example: "=NOW()",
    },
    FunctionDoc {
        name: "DATE",
        signature: "DATE(year, month, day)",
        category: "Date & Financial",
        summary: "Constructs a spreadsheet serial date from year, month, and day.",
        example: "=DATE(2026, 12, 3)",
    },
    FunctionDoc {
        name: "YEAR",
        signature: "YEAR(date)",
        category: "Date & Financial",
        summary: "Extracts the four-digit year from a serial date or ISO string.",
        example: "=YEAR(DATE(2026, 6, 15))",
    },
    FunctionDoc {
        name: "MONTH",
        signature: "MONTH(date)",
        category: "Date & Financial",
        summary: "Extracts the month (1-12) from a serial date or ISO string.",
        example: "=MONTH(DATE(2026, 6, 15))",
    },
    FunctionDoc {
        name: "DAY",
        signature: "DAY(date)",
        category: "Date & Financial",
        summary: "Extracts the day of month (1-31) from a serial date or ISO string.",
        example: "=DAY(DATE(2026, 6, 15))",
    },
    FunctionDoc {
        name: "PMT",
        signature: "PMT(rate, nper, pv, [fv], [type])",
        category: "Date & Financial",
        summary: "Calculates the constant periodic payment for a loan or annuity.",
        example: "=PMT(0.05/12, 60, 10000)",
    },
    FunctionDoc {
        name: "FV",
        signature: "FV(rate, nper, pmt, [pv], [type])",
        category: "Date & Financial",
        summary: "Calculates the future value of an investment with constant payments.",
        example: "=FV(0.06/12, 120, -200)",
    },
    FunctionDoc {
        name: "PV",
        signature: "PV(rate, nper, pmt, [fv], [type])",
        category: "Date & Financial",
        summary: "Calculates the present value of a series of future payments.",
        example: "=PV(0.05/12, 60, -188.71)",
    },
    FunctionDoc {
        name: "NPV",
        signature: "NPV(rate, value1, [value2], ...)",
        category: "Date & Financial",
        summary: "Calculates the net present value of periodic cash flows.",
        example: "=NPV(0.08, B2:B6)",
    },
    FunctionDoc {
        name: "RATE_SIMPLE",
        signature: "RATE_SIMPLE(principal, final_amount, periods)",
        category: "Date & Financial",
        summary: "Calculates the simple interest rate per period: ((final - principal) / principal) / periods.",
        example: "=RATE_SIMPLE(1000, 1200, 2)",
    },
    // Boredroom Easter Eggs
    FunctionDoc {
        name: "MEANING",
        signature: "MEANING()",
        category: "Boredroom Specials",
        summary: "Returns the answer to life, the universe, and quarterly OKRs (42).",
        example: "=MEANING()",
    },
    FunctionDoc {
        name: "SYNERGY",
        signature: "SYNERGY()",
        category: "Boredroom Specials",
        summary: "Generates a rotating deadpan corporate buzzword strategy statement.",
        example: "=SYNERGY()",
    },
    FunctionDoc {
        name: "COFFEENEEDED",
        signature: "COFFEENEEDED(hours)",
        category: "Boredroom Specials",
        summary: "Estimates cups of coffee required to survive the given hours of meetings.",
        example: "=COFFEENEEDED(6)",
    },
    FunctionDoc {
        name: "CONFETTI",
        signature: "CONFETTI()",
        category: "Boredroom Specials",
        summary: "Returns a celebratory string and triggers Boredroom's confetti cannon!",
        example: "=CONFETTI()",
    },
];

/// Search functions for formula bar autocomplete (prefix matches first, then substring matches).
pub fn search_functions(query: &str) -> Vec<&'static FunctionDoc> {
    let q = query.trim().to_ascii_uppercase();
    if q.is_empty() {
        return FUNCTION_CATALOG.iter().collect();
    }
    let mut prefix: Vec<&'static FunctionDoc> = Vec::new();
    let mut contains: Vec<&'static FunctionDoc> = Vec::new();
    for doc in FUNCTION_CATALOG {
        if doc.name.starts_with(&q) {
            prefix.push(doc);
        } else if doc.name.contains(&q)
            || doc.category.to_ascii_uppercase().contains(&q)
            || doc.summary.to_ascii_uppercase().contains(&q)
        {
            contains.push(doc);
        }
    }
    prefix.sort_by_key(|d| d.name);
    contains.sort_by_key(|d| d.name);
    prefix.extend(contains);
    prefix
}

/// Look up documentation for an exact function name (case-insensitive).
pub fn get_function_doc(name: &str) -> Option<&'static FunctionDoc> {
    let upper = name.trim().to_ascii_uppercase();
    FUNCTION_CATALOG.iter().find(|doc| doc.name == upper)
}
